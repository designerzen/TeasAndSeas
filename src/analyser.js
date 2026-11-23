// Contract analysis.
// Takes plain text and returns a list of phrases, each one scored for
//   valence  : -1 (bad for you) to +1 (good for you)
//   severity :  0 (harmless) to 1 (exploitative)
// along with the reasons why, so that the music and the visuals can follow

import afinn from 'sentiment/languages/en/labels.json'
import { WORDS } from './lexicon'
import { splitWords, splitPhrases, isPivot } from './text'
import { buildDocument, sourceSpan } from './contract-document'
import { assessClause, amountsIn } from './clause-rules'
// general sentiment is only a hint in legal text
const AFINN_WEIGHT = 0.3
const DOOM = 0.6
const clamp = (value, min = -1, max = 1) => Math.min(max, Math.max(min, value))

export const scoreWord = norm => {
    if (norm in WORDS) {
        return WORDS[norm]
    }
    return norm in afinn ? afinn[norm] * AFINN_WEIGHT : 0
}

// Resolve the legal effect first; phrase lengths only control performance.
const analyseClause = (clause, document) => {
    const assessment = assessClause(clause, document)
    Object.assign(clause, assessment)
    const words = splitWords(clause.text)
    words.forEach(word => {
        const hit = assessment.hits.find(hit => word.start < hit.end && word.end > hit.start)
        word.score = hit ? clamp(hit.score, -3, 3)
            : Math.sign(assessment.valence) * Math.abs(scoreWord(word.norm)) * 0.3
        word.trigger = assessment.severity >= DOOM && assessment.valence < 0 && !!hit && hit.score < 0
    })
    return splitPhrases(words).map(indexes => {
        const selected = indexes.map(index => words[index])
        const start = selected[0].start
        const end = selected[selected.length - 1].end
        const location = sourceSpan(document, clause, start, end)
        return finalise({
            sentence: clause.sentence, clauseId: clause.id, assessmentId: clause.assessmentId || clause.id,
            section: clause.section, pages: clause.pages,
            text: clause.text.slice(start, end), start: location.start, end: location.end,
            words: selected.map(({ text, norm, score, trigger }) => ({ text, norm, score, trigger })),
            valence: assessment.valence, severity: assessment.severity, confidence: assessment.confidence,
            issues: assessment.issues, dimensions: assessment.dimensions, evidence: assessment.evidence,
            categories: assessment.categories, reason: assessment.reason,
            pivot: isPivot(words, indexes[0]), source: 'rules'
        })
    })
}

// derived values that depend on the scores (the scores can be replaced later)
export const finalise = phrase => {
    phrase.valence = clamp(Number.isFinite(phrase.valence) ? phrase.valence : 0)
    phrase.severity = clamp(Number.isFinite(phrase.severity) ? phrase.severity : 0, 0, 1)
    phrase.confidence = clamp(phrase.confidence ?? 1, 0, 1)
    phrase.uncertainty = 1 - phrase.confidence
    phrase.doom = phrase.severity >= DOOM && phrase.confidence >= 0.6
    phrase.beneficiary = phrase.valence > 0.15 ? 'you' : phrase.valence < -0.15 ? 'them' : 'neutral'
    return phrase
}

// Rebuild musical word cues after a contextual review. Old lexical accusations
// must not keep singing when the phrase's interpretation has changed.
export const rescoreWords = phrase => {
    phrase.words = phrase.words.map(word => {
        const charged = Math.abs(scoreWord(word.norm)) >= 0.6
            && (phrase.evidence || []).some(span => span.quote.toLowerCase().includes(word.norm))
        const score = Math.sign(phrase.valence) * (charged ? Math.max(0.4, Math.abs(phrase.valence) * 3) : Math.abs(phrase.valence) * 0.4)
        return { ...word, score, trigger: phrase.doom && phrase.valence < 0 && charged }
    })
    return phrase
}

const VERDICTS = [
    { below: -0.5, label: 'Exploitative', summary: 'Several assessed terms place substantial risk on you.' },
    { below: -0.2, label: 'One-sided', summary: 'The assessed terms lean against you.' },
    { below: 0.2, label: 'Balanced', summary: 'No clear imbalance detected in the assessed terms.' },
    { below: 0.4, label: 'Fair', summary: 'The assessed terms include protections in your favour.' },
    { below: Infinity, label: 'Favourable', summary: 'The assessed terms lean in your favour.' }
]

export const summarise = phrases => {
    // Each legal clause counts once, regardless of its karaoke phrase count.
    const groups = new Map()
    phrases.forEach((phrase, index) => {
        const id = phrase.assessmentId || phrase.clauseId || `phrase-${index}`
        const group = groups.get(id) || []
        group.push(phrase)
        groups.set(id, group)
    })
    const clauses = [...groups.values()].map(group => ({
        valence: group.reduce((sum, p) => sum + p.valence, 0) / group.length,
        severity: Math.max(...group.map(p => p.severity)),
        confidence: Math.min(...group.map(p => p.confidence ?? 1))
    }))
    const assessed = clauses.filter(c => Math.abs(c.valence) >= 0.05 || c.severity >= 0.1)
    const weight = assessed.reduce((sum, c) => sum + 1 + c.severity, 0)
    let balance = weight ? assessed.reduce((sum, c) => sum + c.valence * (1 + c.severity), 0) / weight : 0
    const critical = clauses.filter(c => c.severity >= 0.75 && c.valence < -0.2 && c.confidence >= 0.6).length
    const uncertain = clauses.filter(c => c.confidence < 0.6).length
    let verdict = VERDICTS.find(item => balance < item.below)
    if (critical && balance >= -0.5) {
        balance = Math.min(balance, -0.25)
        verdict = { label: 'High risk', summary: 'Serious risks remain despite protections elsewhere in the contract.' }
    } else if (!assessed.length && uncertain) {
        verdict = { label: 'Needs context', summary: 'The available text does not support a confident assessment.' }
    }
    const ranked = (test, score, count) => {
        const seen = new Set()
        return phrases.map((phrase, index) => ({ phrase, index })).filter(({ phrase }) => test(phrase))
            .sort((a, b) => score(b.phrase) - score(a.phrase)).filter(({ phrase, index }) => {
                const key = phrase.assessmentId || phrase.clauseId || index
                if (seen.has(key)) return false
                seen.add(key); return true
            }).slice(0, count).map(item => item.index)
    }
    return {
        balance, ...verdict, critical, uncertain,
        confidence: clauses.length ? clauses.reduce((sum, c) => sum + c.confidence, 0) / clauses.length : 1,
        coverage: { clauses: clauses.length, assessed: assessed.length, needsContext: uncertain },
        doom: phrases.filter(p => p.doom).length,
        against: phrases.filter(p => p.beneficiary === 'them').length,
        inFavour: phrases.filter(p => p.beneficiary === 'you').length,
        words: phrases.reduce((sum, p) => sum + p.words.length, 0),
        worst: ranked(p => p.severity > 0.3, p => p.severity, 5),
        best: ranked(p => p.valence > 0.3, p => p.valence, 3)
    }
}

export const analyse = (text, options = {}) => {
    const document = buildDocument(text, options)
    if (!document.contractValue) {
        const price = document.clauses.find(c => /\b(?:agreed price|contract value|subscription price|annual fee|monthly fee)\b/i.test(c.text))
        if (price) document.contractValue = amountsIn(price.text)[0] || null
    }
    const phrases = document.clauses.flatMap(clause => analyseClause(clause, document))
    document.clauses.forEach(clause => { delete clause._offsets; delete clause.hits })
    delete document.resolveParty
    delete document._byId
    return { phrases, document, sentences: document.sentences, overall: summarise(phrases) }
}
