// A bounded, inspectable clause interpreter. These are risk heuristics, not
// findings about enforceability. Missing parties and references stay explicit.
import { CATEGORIES, POSSESSIVES, PREPOSITIONS, DETERMINERS } from './lexicon'
import { splitWords } from './text'
import { relatedClauses, sourceSpan } from './contract-document'

const clamp = value => Math.max(0, Math.min(1, value))
const NUMBER_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
    eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const numberValue = text => {
    if (/^\d/.test(text)) return Number(text.replace(/,/g, ''))
    let total = 0
    let group = 0
    for (const word of text.toLowerCase().split(/[ -]+/)) {
        if (word in NUMBER_WORDS) group += NUMBER_WORDS[word]
        else if (word === 'hundred') group = (group || 1) * 100
        else if (word === 'thousand' || word === 'million') { total += (group || 1) * (word === 'thousand' ? 1000 : 1000000); group = 0 }
    }
    return total + group
}
export const amountsIn = text => {
    const result = []
    const words = '(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|and)[ -]+){0,9}'
    const matcher = new RegExp(`([$£€]|USD|GBP|EUR)\\s*(\\d[\\d,]*(?:\\.\\d+)?)|\\b(${words}(?:\\d[\\d,]*(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million))\\s+(pounds?|dollars?|euros?)\\b`, 'gi')
    for (const match of text.matchAll(matcher)) {
        const amount = numberValue(match[2] || match[3])
        const currency = /£|GBP|pound/i.test(match[1] || match[4]) ? 'GBP' : /€|EUR|euro/i.test(match[1] || match[4]) ? 'EUR' : 'USD'
        if (Number.isFinite(amount)) result.push({ amount, currency, text: match[0], at: match.index })
    }
    return result
}

const subjectAt = (clause, position, document, inherited) => {
    const before = clause.text.slice(0, position).replace(/,\s*(?:if|when|after|unless|acting|following|provided that)\b[^,]*,/gi, ',')
    // Passive voice reverses actor and recipient: "you are indemnified by X".
    const passive = clause.text.slice(position).match(/^(?:indemnified|compensated|reimbursed|paid)\b.{0,30}?\bby\s+(?:the\s+)?([\w'-]+(?:\s+[\w'-]+){0,3})/i)
        || clause.text.match(/\b(?:shall be|will be|must be|are|is)\s+(?:indemnified|compensated|reimbursed|paid)\s+by\s+(?:the\s+)?([\w'-]+(?:\s+[\w'-]+){0,3})/i)
    if (passive) {
        const names = passive[1].split(/\s+/)
        for (let size = names.length; size > 0; --size) {
            const party = document.resolveParty(names.slice(0, size).join(' '))
            if (party) return party
        }
        return null
    }
    const words = splitWords(before)
    for (let i = words.length - 1; i >= 0; --i) {
        const word = words[i]
        if (POSSESSIVES.has(word.norm) || /['’]s$|s['’]$/.test(word.norm)) continue
        let previous = i - 1
        while (previous >= 0 && DETERMINERS.has(words[previous].norm)) previous--
        if (previous >= 0 && PREPOSITIONS.has(words[previous].norm)) continue
        // Prefer full defined names, including multi-word company names.
        for (let size = 3; size >= 1; --size) {
            const name = words.slice(Math.max(0, i - size + 1), i + 1).map(item => item.norm).join(' ')
            const party = document.resolveParty(name)
            if (party) return party
        }
    }
    return inherited || null
}

const negated = (text, hit) => {
    // A negation belongs to its predicate, not to everything later in a sentence.
    const before = text.slice(0, hit.start).split(/[,;]|\b(?:but|however|and|or)\b/i).pop()
    const after = text.slice(hit.end)
    return /\bnothing\b.{0,160}\b(?:will|shall)\s+(?:give|allow)\b/i.test(text.slice(0, hit.start))
        || /\b(?:(?:do|does|shall|will|must|may|can|are|is|was|were|be)\s+not|no|never|cannot|neither)\b(?:[\s-]+[\w'-]+){0,9}[\s-]*$/i.test(before)
        || /\b(?:aren['’]t|isn['’]t|don['’]t|doesn['’]t|won['’]t|can['’]t|mustn['’]t)\b(?:[\s-]+[\w'-]+){0,9}[\s-]*$/i.test(before)
        || /\bnot\s*$/i.test(before)
        || /^(?:\s+\w+){0,8}\s+(?:does|do|shall|will)\s+not\s+apply\b/i.test(after)
}

const RISKS = { waiver: 0.82, ip: 0.7, indemnity: 0.78, liability: 0.58, unilateral: 0.62,
    unchecked: 0.62, termination: 0.5, lockin: 0.4, dispute: 0.46, data: 0.6, restrict: 0.13,
    grant: 0.18, obligation: 0.06, consent: 0.72, protect: 0.6, notice: 0.25 }
const DIMENSIONS = { waiver: 'rights', ip: 'rights', grant: 'rights', indemnity: 'financial', liability: 'remedies',
    unilateral: 'control', unchecked: 'control', termination: 'control', lockin: 'financial', dispute: 'remedies', data: 'rights',
    restrict: 'control', obligation: 'financial', consent: 'rights', protect: 'remedies', notice: 'remedies' }

export const assessClause = (clause, document) => {
    const related = relatedClauses(document, clause)
    const parent = related.clauses.find(item => item.id === clause.parentId)
    const antecedent = parent || (/^(?:this|that|such|the foregoing)\s+indemnity\b/i.test(clause.text) ? related.clauses.find(item => item.start < clause.start) : null)
    const predicate = antecedent?.text.search(/\b(?:shall|must|may|will|indemnif\w*)\b/i)
    const inherited = antecedent ? subjectAt(antecedent, predicate >= 0 ? predicate : antecedent.text.length, document) : null
    const dependencies = related.clauses.filter(item => item.id !== clause.parentId)
    const context = [clause.text, ...dependencies.map(item => item.text)].join(' ')
    const issues = [...clause.issues, ...dependencies.flatMap(item => item.issues), ...document.perspectiveIssues]
    if (related.truncated) issues.push('Some linked context exceeds the review budget')
    const heading = !/[.!?;:]$/.test(clause.text) && clause.text.split(/\s+/).length < 12
        && !/\b(?:shall|must|may|will|grants?|waiv\w*|retain\w*|means|agree\w*)\b/i.test(clause.text)
    const evidence = []
    const facts = []
    const dimensions = { financial: 0, rights: 0, control: 0, remedies: 0, duration: 0 }
    if (heading || clause.definition || /\b(?:shall|must|will)\s*:$/.test(clause.text)
        || /^(?:a |selected |these are |this is )?(?:shortened |short |plain-English |selected )*(?:paraphrase|licence terms|provisions|historical)/i.test(clause.text)) {
        return { valence: 0, severity: 0, confidence: issues.length ? 0.45 : 1, issues, facts, evidence, dimensions, hits: [], reason: '', categories: [] }
    }

    const candidates = []
    CATEGORIES.forEach(category => {
        for (const match of clause.text.matchAll(new RegExp(category.pattern.source, 'gi'))) {
            // "non-exclusive" is not an exclusive rights transfer.
            if (['ip', 'restrict'].includes(category.id) && /non[- ]$/i.test(clause.text.slice(0, match.index))) continue
            candidates.push({ category, start: match.index, end: match.index + match[0].length, text: match[0] })
        }
    })
    // Permissions to copy, sell and adapt matter even without a magic keyword.
    const permission = /\b(?:you may|you have the right to)\s+(?:use|copy|share|adapt|sell|show|distribute|cancel)\b/i.exec(clause.text)
    if (permission) candidates.push({ category: { id: 'protect', label: 'Permission', kind: 'protect', weight: 2.2 }, start: permission.index, end: permission.index + permission[0].length, text: permission[0] })
    const payment = /\b(?:will|shall)\s+(?:pay you|compensate you|credit you)\b|\byou are entitled to say no\b/i.exec(clause.text)
    if (payment) candidates.push({ category: { id: 'protect', label: 'Protection', kind: 'protect', weight: 1.8 }, start: payment.index, end: payment.index + payment[0].length, text: payment[0] })
    candidates.sort((a, b) => b.category.weight - a.category.weight || a.start - b.start)
    const hits = []
    const seen = new Map()
    let confidence = issues.length ? 0.55 : 0.95
    let net = 0
    let severity = 0
    for (const hit of candidates) {
        if (hits.some(other => hit.start < other.end && hit.end > other.start)) continue
        const { category } = hit
        const actor = subjectAt(clause, hit.start, document, inherited)
        const after = clause.text.slice(hit.end)
        const incoming = /\b(?:grants?|licen[cs]es?)\b.{0,25}\byou\b/i.test(clause.text)
            && !/^\s*(?:\d+[.)]\s*)?you\b/i.test(clause.text)
        let direction = category.kind === 'harm' ? -1 : category.kind === 'protect' ? 1
            : category.kind === 'burden' ? actor === 'you' ? -1 : actor === 'them' ? 0.8 : 0
                : category.kind === 'power' ? actor === 'you' ? 0.8 : actor === 'them' ? -1 : 0 : 0
        const signerDirection = document.resolveParty('you') === 'them' ? -1 : 1
        if (category.kind === 'harm' || category.kind === 'protect') direction *= signerDirection
        if (category.id === 'protect' && /^(?:retains?|remains?|right to)/i.test(hit.text) && actor) direction = actor === 'you' ? 1 : -1
        if (category.id === 'protect' && /^refund/i.test(hit.text) && /\b(?:shall|must|will)\s*$/i.test(clause.text.slice(0, hit.start)) && actor) direction = actor === 'you' ? -1 : 1
        if ((category.id === 'ip' || category.id === 'grant') && incoming) direction = signerDirection
        if (category.kind === 'consent') {
            const ownerMatch = after.match(/^\s+of\s+(?:the\s+)?([\w'-]+)/i)
            const owner = /\byour\b/i.test(hit.text) ? document.resolveParty('you')
                : ownerMatch ? document.resolveParty(ownerMatch[1]) : null
            direction = owner === 'you' ? negated(clause.text, hit) ? 1 : -1 : owner === 'them' ? -0.35 : 0
        } else if (negated(clause.text, hit)) direction *= -1
        const unknown = !direction
        if (unknown) { confidence = Math.min(confidence, 0.45); issues.push(`Unresolved actor for ${category.label.toLowerCase()}`) }

        let weight = category.weight
        let risk = RISKS[category.id] || 0.2
        if (category.id === 'ip' && direction < 0 && /\b(?:perpetual|irrevocable|in perpetuity)\b/i.test(clause.text)) risk = 0.85
        const conditions = [...clause.text.matchAll(/\b(?:except|unless|provided that|only if|subject to|solely to|until)\b[^.;]*/gi)].map(match => match[0])
        const amounts = amountsIn(context)
        const cap = /\b(?:capped|limited)\s+(?:at|to)|\bmaximum (?:aggregate )?liability\b/i.test(context)
        const capException = /\b(?:cap|limit\w*)\b.{0,50}\b(?:not apply|exclu\w*)\b.{0,50}\bindemni|\bindemni\w*\b.{0,60}\b(?:exclu\w*|not apply|outside)\b/i.test(context)
        const ownCap = (signerDirection > 0 && /\b(?:your|customer['’]s|you[r]? total)\b.{0,60}\bliability\b/i.test(context))
            || (actor === 'you' && /\bindemnif\w*\b.{0,80}\b(?:capped|limited)\b/i.test(clause.text))
            || (actor === 'you' && [clause, ...dependencies].some(item => /^(?:this|that|such|the foregoing)\s+indemnity\b[^.;]{0,70}\b(?:capped|limited)\b/i.test(item.text)))
        if (direction < 0 && category.id === 'indemnity' && cap && ownCap && !capException) {
            risk *= 0.4; weight *= 0.45
            evidence.push(...dependencies.filter(item => /\b(?:cap|limit)/i.test(item.text)).map(item => sourceSpan(document, item)))
        }
        if (capException) {
            const explicit = /\b(?:cap|limit)\b[^.;]{0,35}\bnot apply to indemnities\b|\bindemnities\b[^.;]{0,30}\bexcluded from\b[^.;]{0,20}\bcap\b/i.test(context)
            issues.push(explicit ? 'The financial cap excludes indemnities and was not used as protection' : 'The financial cap has exclusions requiring review')
            if (!explicit) confidence = Math.min(confidence, 0.55)
            evidence.push(...dependencies.filter(item => /\b(?:cap|limit)/i.test(item.text)).map(item => sourceSpan(document, item)))
        }
        if (direction < 0 && category.id === 'indemnity' && /\bexcept\b.{0,90}\b(?:negligence|breach|misconduct)\b/i.test(context)) { risk *= 0.8; weight *= 0.8 }
        if (category.id === 'obligation') { weight *= 0.23; if (actor === 'them') weight *= 3 }
        if (category.id === 'restrict') weight *= 0.3
        if ((category.id === 'ip' || category.id === 'grant') && direction < 0 && /\b(?:solely|only)\b.{0,45}\b(?:service|project)\b/i.test(context)
            && !/\b(?:perpetual|irrevocable|exclusive licence)\b/i.test(context)) { risk = 0.12; weight *= 0.3 }
        if (category.id === 'lockin' && /\bfee\b/i.test(hit.text) && amounts.length) {
            const fee = amountsIn(clause.text)[0]
            const price = document.contractValue
            if (fee) {
                risk = price?.amount > 0 && price.currency === fee.currency ? clamp(0.12 + fee.amount / price.amount * 0.4)
                    : Math.min(0.85, 0.12 + Math.log10(1 + fee.amount) * 0.13)
                weight *= 0.5 + risk
                if (!price) issues.push('Fee assessed without a known transaction value')
            }
        }
        if (category.id === 'restrict' && /\b(?:nuclear weapons|chemical weapons|biological weapons|harass|unlawful)\b/i.test(clause.text)) { direction = 0; risk = 0 }
        if (category.id === 'indemnity' && /\b(?:uncapped|unlimited|without (?:any )?financial limit)\b/i.test(context)) { risk = Math.max(risk, 0.9); weight *= 1.15 }
        const repetition = seen.has(category.id) ? 0.3 : 1
        seen.set(category.id, true)
        const score = direction * weight * repetition
        net += score
        if (direction < 0) {
            severity = Math.max(severity, risk)
            dimensions[DIMENSIONS[category.id] || 'control'] = Math.max(dimensions[DIMENSIONS[category.id] || 'control'], risk)
            if (/\b(?:perpetual|irrevocable|in perpetuity)\b/i.test(context) && category.id === 'ip') dimensions.duration = 0.9
        }
        const span = sourceSpan(document, clause, hit.start, hit.end)
        evidence.push(span)
        facts.push({ actor, beneficiary: direction > 0 ? 'you' : direction < 0 ? 'them' : null,
            action: category.id, modality: /\b(?:must not|shall not|may not)\b/i.test(clause.text) ? 'prohibition'
                : /\bmay\b/i.test(clause.text) ? 'permission' : 'obligation',
            conditions, amounts, cap: cap && ownCap && !capException,
            duration: context.match(/\b(?:perpetual|in perpetuity|irrevocable)|\b(?:for|until|within)\b[^.;,]{0,70}/i)?.[0] || null,
            purpose: context.match(/\b(?:solely|only)\s+(?:to|for)\b[^.;,]{0,100}/i)?.[0] || null,
            reciprocal: /\b(?:each party|both parties|either party|either of us|mutual(?:ly)?)\b/i.test(clause.text),
            references: clause.references, evidence: span })
        hits.push({ ...hit, score, subject: actor })
    }
    if (/\b(?:subject to|except as|as defined in)\b/i.test(clause.text) && !clause.references.length && !dependencies.length) {
        issues.push('Qualifier needs additional context'); confidence = Math.min(confidence, 0.55)
    }
    if (/\b(?:priority|prevail|notwithstanding)\b/i.test(clause.text)) {
        issues.push('Precedence rule requires contextual review'); confidence = Math.min(confidence, 0.55)
    }
    const valence = Math.tanh(net / 3)
    const ranked = [...hits].sort((a, b) => (valence < 0 ? a.score - b.score : b.score - a.score))
    const strongest = ranked.find(hit => hit.score)
    const reason = strongest ? `${strongest.category.label}: ${strongest.score > 0 ? 'benefits you' : 'places risk on you'}${facts.some(fact => fact.cap) ? '; financial cap considered' : ''}.` : ''
    return { valence, severity: confidence < 0.6 ? Math.min(severity, 0.45) : severity, confidence,
        issues: [...new Set(issues)], facts, evidence, dimensions, hits, reason,
        categories: [...new Set(ranked.filter(hit => hit.score).map(hit => hit.category.label))] }
}
