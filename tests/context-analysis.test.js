import { describe, expect, test } from 'vitest'
import { analyse, summarise } from '../src/analyser'
import { amountsIn } from '../src/clause-rules'
import { emotionFor, blendMood } from '../src/composer'

const first = (text, options) => analyse(text, options).phrases[0]
const indemnity = 'You shall indemnify the Company against all claims'

describe('clause meaning before musical phrasing', () => {
    test.each([
        ['You are entitled to a refund.', 'You are not entitled to a refund.'],
        ['A refund will be paid.', 'No refund will be paid.'],
        ['You do not waive your rights.', 'You waive your rights.'],
        ['This agreement does not automatically renew.', 'This agreement will automatically renew.'],
        ['You are entitled to a refund.', "You aren't entitled to a refund."]
    ])('recognises a change in meaning: %s', (positive, negative) => {
        expect(first(positive).valence).toBeGreaterThan(0)
        expect(first(negative).valence).toBeLessThan(0)
    })

    test('unrelated negatives do not govern another predicate or a refundable deposit', () => {
        const result = analyse('We do not promise to notify you, and we may use your recordings without your consent.')
        expect(result.phrases.find(p => p.text.includes('without your consent')).valence).toBeLessThan(0)
        expect(first('Any deposit paid for work not yet started is refundable.').valence).toBeGreaterThan(0)
        expect(first('The arbitration provision in clause 12 does not apply to you.').valence).toBeGreaterThan(0)
    })

    test('active, passive and qualified indemnities preserve their actor', () => {
        const active = first('The Company shall indemnify you against all claims.')
        const passive = first('You shall be indemnified by the Company against all claims.')
        const long = first('The Company, acting through its appointed representatives and advisers in connection with the services described in Schedule A, shall indemnify you against all claims.')
        expect(passive.valence).toBe(active.valence)
        expect(long.valence).toBeGreaterThan(0)
    })

    test('definitions and list introductions supply parties; perspective can be reversed', () => {
        const text = 'Meridian means the Company. Acme means the Customer. Meridian shall indemnify Acme against all claims.'
        const result = analyse(text)
        expect(result.phrases.at(-1).valence).toBeGreaterThan(0)
        expect(analyse(text, { party: 'Meridian' }).phrases.at(-1).valence).toBeLessThan(0)
        const list = analyse('The Company shall:\n(a) provide reasonable notice;\n(b) pay you compensation;\n(c) indemnify you against all losses.')
        expect(list.phrases.find(p => p.text.includes('indemnify')).valence).toBeGreaterThan(0)
        expect(list.document.clauses.at(-1).parentId).toBeTruthy()
    })

    test('financial caps and negligence exceptions mitigate the whole obligation', () => {
        const unbounded = first(`${indemnity}, without any financial limit.`)
        const capped = analyse(`${indemnity}, capped at one hundred pounds.`)
        expect(capped.phrases.every(p => p.severity < unbounded.severity && !p.doom)).toBe(true)
        expect(new Set(capped.phrases.map(p => p.clauseId)).size).toBe(1)
        expect(first(`${indemnity} except claims caused by the Company's negligence.`).severity).toBeLessThan(unbounded.severity)
    })

    test('cross-references retrieve caps even when sections move', () => {
        const obligation = `1. ${indemnity}, subject to clause 12.`
        const cap = '12. Your total liability is capped at one hundred pounds.'
        for (const text of [`${obligation}\n\n${cap}`, `${cap}\n\n${obligation}`]) {
            const result = analyse(text)
            const clause = result.document.clauses.find(c => c.text.includes('indemnify'))
            expect(clause.facts.find(f => f.action === 'indemnity').cap).toBe(true)
            expect(clause.severity).toBeLessThan(0.5)
            expect(clause.evidence.some(e => e.quote.includes('capped'))).toBe(true)
        }
    })

    test('a missing reference is uncertain, not an inferred protection', () => {
        const phrase = first(`${indemnity}, subject to clause 99.`)
        expect(phrase.confidence).toBeLessThan(0.6)
        expect(phrase.doom).toBe(false)
        expect(phrase.issues.join(' ')).toContain('Unresolved reference')
        expect(emotionFor(blendMood(null, phrase))).toBe('uncertain')
    })

    test('an explicit indemnity exclusion is not mistaken for a protective cap', () => {
        const a = analyse(`1. ${indemnity}, subject to clause 12.\n\n12. Your total liability is capped at £100. This cap does not apply to indemnities.`)
        const clause = a.document.clauses[0]
        expect(clause.facts.find(f => f.action === 'indemnity').cap).toBe(false)
        expect(clause.severity).toBeGreaterThan(0.7)
        expect(clause.confidence).toBeGreaterThan(0.6)
        expect(clause.evidence.some(e => e.quote.includes('not apply'))).toBe(true)
    })

    test('separate continuation sentences, subclauses and multiple references retain context', () => {
        const continuation = analyse(`${indemnity}. This indemnity is capped at £100.`)
        expect(continuation.phrases[0].severity).toBeLessThan(0.5)
        const linked = analyse(`1. ${indemnity}, subject to clauses 12 and 13.\n\n12. Your total liability is capped at £100.\n\n13. You have the right to cancel.`)
        expect(linked.document.clauses[0].references).toEqual(['12', '13'])
        expect(linked.document.clauses[0].issues).toHaveLength(0)
        const nested = analyse('1. The Company shall:\n(a) indemnify you against all claims.\n\n2. The protection in clause 1(a) survives termination.')
        expect(nested.document.clauses.at(-1).linkedClauseIds).toContain(nested.document.clauses[1].id)
    })

    test('unmapped perspectives are disclosed and provider ownership is not mistaken for your protection', () => {
        expect(first('You waive your rights.', { party: 'Unknown Holdings' }).confidence).toBeLessThan(0.6)
        expect(first('The Company retains ownership of your recordings.').valence).toBeLessThan(0)
        expect(first('You retain ownership of your recordings.').valence).toBeGreaterThan(0)
        expect(first('The Company, if the Customer requests assistance, shall indemnify you against all claims.').valence).toBeGreaterThan(0)
    })

    test('fees reflect exposure and available transaction value', () => {
        const fee = amount => first(`You must pay a cancellation fee of ${amount}.`)
        expect(fee('fifty thousand pounds').severity).toBeGreaterThan(fee('five pounds').severity)
        const same = 'You must pay a cancellation fee of £50.'
        expect(first(same, { contractValue: { amount: 1000, currency: 'GBP' } }).severity)
            .toBeLessThan(first(same, { contractValue: { amount: 10, currency: 'GBP' } }).severity)
        expect(amountsIn('five pounds and fifty thousand pounds').map(a => a.amount)).toEqual([5, 50000])
    })

    test('incoming open licences are benefits and ordinary obligations are not exploitation', () => {
        expect(first('The creator grants you a worldwide, perpetual, irrevocable, royalty-free licence to use the work.').valence).toBeGreaterThan(0)
        expect(first('You grant us a non-exclusive licence solely to provide the service until you delete the content.').severity).toBeLessThan(0.3)
        expect(analyse('You must pay the agreed price of ten pounds.').overall.label).toBe('Balanced')
        expect(first('You must not use the application to manufacture nuclear weapons.').severity).toBeLessThan(0.2)
        expect(first('Limitation of liability').valence).toBe(0)
        expect(first('You shall refund the Company.').valence).toBeLessThan(0)
        expect(first('The Company shall refund you.').valence).toBeGreaterThan(0)
    })

    test('evidence survives line wrapping, Unicode quotes and repeated source text', () => {
        const text = 'TERMS\r\n\r\nYou shall\r\n indemnify the Company against all claims.\r\n\r\nYou shall indemnify the Company against all claims.'
        const result = analyse(text)
        for (const clause of result.document.clauses) {
            for (const evidence of clause.evidence) expect(text.slice(evidence.start, evidence.end)).toBe(evidence.quote)
        }
        expect(result.phrases.at(-1).start).toBeGreaterThan(result.phrases[1].start)
        expect(JSON.parse(JSON.stringify(result)).document.text).toBe(text)
    })
})

describe('verdict calibration', () => {
    test('neutral padding and karaoke splitting do not change a verdict', () => {
        const text = 'You must pay the agreed price of ten pounds.'
        const basic = analyse(text)
        const padded = analyse(`${text}\n\n${'The service begins on Monday.\n\n'.repeat(100)}`)
        expect(padded.overall.balance).toBe(basic.overall.balance)
        const phrase = basic.phrases[0]
        expect(summarise([phrase, { ...phrase, text: 'Continuation' }]).balance).toBe(basic.overall.balance)
    })

    test('a critical clause cannot be averaged into an unqualified favourable verdict', () => {
        const result = analyse(`You irrevocably waive all claims against the Company. ${'You have the right to cancel. '.repeat(15)}`)
        expect(result.overall.critical).toBeGreaterThan(0)
        expect(['High risk', 'Exploitative']).toContain(result.overall.label)
        expect(result.overall.worst.length).toBeGreaterThan(0)
    })
})
