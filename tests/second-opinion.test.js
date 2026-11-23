import { describe, expect, test, vi } from 'vitest'
import { analyse } from '../src/analyser'
import { createReviewBatches } from '../src/review-context'
import { reviewAnalysis } from '../src/second-opinion'

const dimensions = { financial: 0, rights: 0, control: 0, remedies: 0, duration: 0 }
const answer = batch => ({ phrases: batch.targets.map(target => {
    const clause = batch.context.find(c => c.id === target.clauseId)
    return { index: target.index, valence: 0.6, severity: 0, confidence: 0.9,
        category: 'Protection', reason: 'The complete clause protects you.', issues: [], dimensions,
        evidence: [{ start: clause.start, end: clause.end, quote: clause.text }] }
}) })

describe('contextual AI review', () => {
    test('requests carry complete obligations, referenced caps and party definitions', () => {
        const a = analyse('Meridian means the Company.\n\n1. You shall indemnify Meridian against all claims, subject to clause 12.\n\n12. Your total liability is capped at £100.')
        const batches = createReviewBatches(a, { maxPhrases: 1 })
        const batch = batches.find(b => b.targets.some(p => p.text.includes('indemnify')))
        expect(batch.context.some(c => c.text.includes('capped at'))).toBe(true)
        expect(batch.context.some(c => c.text.includes('Meridian means'))).toBe(true)
        expect(batch.context.some(c => c.text.includes('subject to clause 12'))).toBe(true)
        expect(new Set(batches.flatMap(b => b.targets.map(p => p.index))).size).toBe(a.phrases.length)
    })

    test('long contracts have complete coverage beyond the old 1,200 phrase limit', async () => {
        const a = analyse(Array.from({ length: 1250 }, (_, i) => `${i + 1}. The service begins on Monday.`).join('\n\n'))
        const result = await reviewAnalysis(a, async batch => answer(batch))
        expect(result).toEqual({ read: a.phrases.length, skipped: 0 })
        expect(result.read).toBeGreaterThan(1200)
        expect(a.phrases.every(p => p.source === 'claude')).toBe(true)
    })

    test('a failure in a later batch preserves every original score and the summary', async () => {
        const a = analyse('You waive your rights. You have the right to cancel.')
        const before = structuredClone(a)
        let calls = 0
        await expect(reviewAnalysis(a, async batch => {
            if (++calls === 2) throw new Error('Simulated network failure')
            return answer(batch)
        }, undefined, { maxPhrases: 1 })).rejects.toThrow('Simulated network failure')
        expect(calls).toBe(2)
        expect(a).toEqual(before)
    })

    test.each(['missing', 'duplicate', 'outside', 'range', 'nonfinite', 'fabricated-evidence', 'unrelated-evidence', 'missing-evidence'])('rejects %s responses without mutation', async defect => {
        const a = analyse('You waive your rights. You shall indemnify the Company.')
        const before = structuredClone(a)
        await expect(reviewAnalysis(a, async batch => {
            const response = answer(batch)
            const first = response.phrases[0]
            if (defect === 'missing') response.phrases.pop()
            if (defect === 'duplicate') response.phrases[1].index = first.index
            if (defect === 'outside') first.index = 100000
            if (defect === 'range') first.severity = 3
            if (defect === 'nonfinite') first.valence = NaN
            if (defect === 'fabricated-evidence') first.evidence[0].quote = 'This clause was never written.'
            if (defect === 'unrelated-evidence') first.evidence = response.phrases[1].evidence
            if (defect === 'missing-evidence') first.evidence = []
            return response
        })).rejects.toThrow('Invalid AI review')
        expect(a).toEqual(before)
    })

    test('successful review updates the musical words, provenance, confidence and verdict together', async () => {
        const a = analyse('You irrevocably waive all your rights.')
        expect(a.phrases[0].words.some(w => w.trigger)).toBe(true)
        const progress = vi.fn()
        await reviewAnalysis(a, async batch => answer(batch), progress)
        expect(a.phrases[0].words.every(w => !w.trigger && w.score >= 0)).toBe(true)
        expect(a.phrases[0].confidence).toBe(0.9)
        expect(a.phrases[0].source).toBe('claude')
        expect(a.overall.label).toBe('Favourable')
        expect(a.review.complete).toBe(true)
        expect(progress).toHaveBeenLastCalledWith(1)
    })

    test('oversized clauses fail explicitly; cancellation also preserves the original analysis', async () => {
        const a = analyse('You shall indemnify the Company against all claims, including ' + 'every possible loss '.repeat(100) + '.')
        const before = structuredClone(a)
        const reviewer = vi.fn()
        await expect(reviewAnalysis(a, reviewer, undefined, { maxCharacters: 500 })).rejects.toThrow('context budget')
        expect(reviewer).not.toHaveBeenCalled()
        expect(a).toEqual(before)
        const controller = new AbortController()
        controller.abort()
        await expect(reviewAnalysis(a, reviewer, undefined, { signal: controller.signal })).rejects.toThrow('cancelled')
        expect(a).toEqual(before)
    })
})
