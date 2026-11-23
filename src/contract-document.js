// Document structure comes before karaoke phrasing. Offsets always refer to
// the original input, even when PDF line wrapping has been joined for reading.
import { normalise, splitSentences } from './text'
import { PARTY_YOU, PARTY_THEM } from './lexicon'

export const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const clean = value => value.toLowerCase().replace(/[“”"]/g, '').replace(/’/g, "'").trim()
const role = value => PARTY_YOU.has(clean(value)) ? 'you' : PARTY_THEM.has(clean(value)) ? 'them' : null

const mappedText = raw => {
    const characters = []
    const offsets = []
    let spaced = true
    for (let i = 0; i < raw.length; ++i) {
        if (/\s/.test(raw[i])) {
            if (!spaced) {
                characters.push(' ')
                offsets.push(i)
                spaced = true
            }
        } else {
            characters.push(raw[i])
            offsets.push(i)
            spaced = false
        }
    }
    return { text: characters.join(''), offsets }
}

// Split independent predicates; keep exceptions, purposes and caps attached.
const units = sentence => {
    const boundaries = [0]
    const independent = /\b(?:provided that|but|however|and)\s+(?=(?:(?:the|each|any)\s+)?[\w'-]+(?:\s+[\w'-]+){0,2}\s+(?:shall|must|may|will|hereby|grants?|waives?|retains?|is|are|does|do)\b)/gi
    for (const match of sentence.matchAll(independent)) {
        if (match.index > 0) boundaries.push(match.index)
    }
    for (const match of sentence.matchAll(/\bprovided that\b(?=.{0,140}\b(?:grants?|waives?|assigns?)\b)/gi)) {
        if (match.index > 0 && !boundaries.includes(match.index)) boundaries.push(match.index)
    }
    boundaries.sort((a, b) => a - b)
    boundaries.push(sentence.length)
    return boundaries.slice(0, -1).map((start, i) => {
        const value = sentence.slice(start, boundaries[i + 1])
        const leading = value.length - value.trimStart().length
        return { text: value.trim(), offset: start + leading }
    }).filter(unit => unit.text)
}

export const buildDocument = (raw, options = {}) => {
    const mapped = mappedText(raw)
    const clauses = []
    let cursor = 0
    let sentence = 0
    let section = null
    let parent = null
    for (const block of normalise(raw)) {
        const marker = block.match(/^(?:clause|section|article|schedule)\s+(\d+(?:\.\d+)*|[A-Z])(?:[.)]|\s|$)/i)
            || block.match(/^(\d+(?:\.\d+)*)(?:[.)]|\s)/)
        const listItem = /^\(?[a-zivx]+\)[ .]/i.test(block)
        if (marker && !listItem) {
            section = marker[1].toLowerCase()
            parent = null
        } else if (!listItem) {
            parent = null
        }
        for (const value of splitSentences(block)) {
            const normalized = value.replace(/\s+/g, ' ')
            const inlineMarker = normalized.match(/^(\d+(?:\.\d+)*)(?:[.)]|\s)/)
            if (inlineMarker) section = inlineMarker[1]
            const at = mapped.text.indexOf(normalized, cursor)
            if (at < 0) throw new Error('Could not preserve the document text locations.')
            cursor = at + normalized.length
            for (const unit of units(normalized)) {
                const position = at + unit.offset
                const offsets = mapped.offsets.slice(position, position + unit.text.length)
                const clause = {
                    id: `clause-${clauses.length}`, sentence,
                    section: listItem && section ? `${section}(${block.match(/^\(?([a-zivx]+)\)/i)[1].toLowerCase()})` : section,
                    text: unit.text, start: offsets[0], end: offsets[offsets.length - 1] + 1,
                    parentId: listItem && parent ? parent.id : null,
                    pages: (options.source?.pages || []).filter(page => page.start < offsets[offsets.length - 1] + 1 && page.end > offsets[0]).map(page => page.page),
                    references: [], linkedClauseIds: [], issues: [], _offsets: offsets
                }
                clauses.push(clause)
                if (/:$/.test(unit.text) && /\b(?:shall|must|will|agrees? to)\b/i.test(unit.text)) parent = clause
            }
            sentence++
        }
    }

    const aliases = Object.create(null)
    const definitions = []
    for (const clause of clauses) {
        const text = clause.text.replace(/^\d+(?:\.\d+)*[.)]?\s*/, '')
        const defined = text.match(/^[“"]?([\w &'-]{1,70})[”"]?\s+(?:means|shall mean|is defined as)\s+(.+?)[.]?$/i)
        if (defined) {
            clause.definition = true
            const term = defined[1].trim()
            definitions.push({ term, clauseId: clause.id, text: clause.text })
            const target = defined[2].replace(/^(?:the|a|an)\s+/i, '').replace(/[.]$/, '').trim()
            aliases[clean(term)] = { name: target, role: role(target) }
        }
        for (const match of text.matchAll(/([A-Z][\w&'-]*(?:\s+(?:[A-Z][\w&'-]*|&)){0,5})\s*\((?:the\s+)?[“"]([^”"]+)[”"]\)/g)) {
            const known = role(match[2]) || role(match[1])
            if (known) aliases[clean(match[1])] = { name: match[2], role: known }
        }
    }
    for (let pass = 0; pass < 3; ++pass) {
        Object.values(aliases).forEach(alias => { alias.role ||= aliases[clean(alias.name)]?.role || null })
    }
    const selected = clean(options.party || '')
    const selectedRole = role(selected) || aliases[selected]?.role
    const perspectiveIssues = selected && !selectedRole ? ['The selected party could not be mapped to a known contract role'] : []
    const resolveParty = name => {
        const key = clean(name).replace(/'s$|s'$/, '')
        if (selected && (key === selected || clean(aliases[key]?.name || '') === selected)) return 'you'
        const found = role(key) || aliases[key]?.role || null
        if (selected && selectedRole === 'them' && found) return found === 'them' ? 'you' : 'them'
        return found
    }
    const sections = new Map()
    clauses.forEach(clause => {
        if (!clause.section) return
        const keys = new Set([clause.section, clause.section.replace(/\([a-z]+\)$/, '')])
        const parts = clause.section.split('.')
        for (let i = 1; i < parts.length; ++i) keys.add(parts.slice(0, i).join('.'))
        keys.forEach(key => {
            if (!sections.has(key)) sections.set(key, [])
            sections.get(key).push(clause.id)
        })
    })
    clauses.forEach((clause, index) => {
        if (clause.parentId) clause.linkedClauseIds.push(clause.parentId)
        for (const match of clause.text.matchAll(/\b(?:clauses?|sections?|articles?|schedules?|paragraphs?)\s+((?:\d+(?:\.\d+)*(?:\([a-z]\))?|[A-Z])(?:\s*(?:,|and)\s*(?:\d+(?:\.\d+)*(?:\([a-z]\))?|[A-Z]))*)/gi)) {
            for (const item of match[1].matchAll(/\b\d+(?:\.\d+)*(?:\([a-z]\))?|\b[A-Z]\b/gi)) {
                const reference = item[0].toLowerCase()
                clause.references.push(reference)
                const targets = sections.get(reference)
                if (targets) clause.linkedClauseIds.push(...targets.filter(id => id !== clause.id))
                else clause.issues.push(`Unresolved reference: ${reference}`)
            }
        }
        definitions.forEach(definition => {
            if (definition.clauseId !== clause.id && new RegExp(`\\b${escapePattern(definition.term)}\\b`, 'i').test(clause.text)) {
                clause.linkedClauseIds.push(definition.clauseId)
            }
        })
        clause.linkedClauseIds = [...new Set(clause.linkedClauseIds)]
        const previous = clauses[index - 1]
        if (previous && previous.section === clause.section && /^(?:this|that|such|the foregoing)\s+(?:indemnity|liability|licen[cs]e|obligation|restriction|cap)\b/i.test(clause.text)) {
            clause.linkedClauseIds.push(previous.id)
            previous.linkedClauseIds.push(clause.id)
            clause.assessmentId = previous.assessmentId || previous.id
        }
    })
    return {
        text: raw, clauses, definitions, aliases, perspective: options.party || 'signer',
        perspectiveIssues, source: options.source || null,
        contractValue: options.contractValue || null, sentences: sentence, resolveParty
    }
}

export const sourceSpan = (document, clause, from = 0, to = clause.text.length) => {
    const start = clause._offsets[from] ?? clause.start
    const end = (clause._offsets[Math.max(from, to - 1)] ?? clause.end - 1) + 1
    return { clauseId: clause.id, section: clause.section, pages: clause.pages, start, end, quote: document.text.slice(start, end) }
}

// Cycles and missing references never recurse forever. Truncated dependency
// graphs are reported, rather than silently being treated as complete context.
export const relatedClauses = (document, clause, limit = 24) => {
    const byId = document._byId || (document._byId = new Map(document.clauses.map(item => [item.id, item])))
    const seen = new Set([clause.id])
    const queue = [...clause.linkedClauseIds]
    const result = []
    while (queue.length && result.length < limit) {
        const id = queue.shift()
        if (seen.has(id)) continue
        seen.add(id)
        const item = byId.get(id)
        if (item) { result.push(item); queue.push(...item.linkedClauseIds) }
    }
    return { clauses: result, truncated: queue.some(id => !seen.has(id)) }
}
