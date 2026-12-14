import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { analyse } from '../src/analyser'
import {
    composeBar, composeMelody, composeEnding, modeFor, tempoFor, blendMood,
    musicForm, nextMusicCells, developMotif, complementaryNotes,
    motifShape, motifSimilarity, restateMotif, MODES, FEEL_DOOM
} from '../src/composer'
import { createMidi, arrange } from '../src/midi'

const preset = name => readFileSync(new URL(`../src/presets/${name}.txt`, import.meta.url), 'utf8')
const mood = (valence, severity = 0, extra = {}) => ({
    valence, severity, doom: severity >= 0.6, pivot: false, beneficiary: valence > 0.15 ? 'you' : valence < -0.15 ? 'them' : 'neutral', ...extra
})

describe('composer', () => {
    test('the mode gets brighter as the valence rises', () => {
        const names = [-1, -0.5, -0.3, 0, 0.1, 0.4, 0.9].map(valence => modeFor(valence).name)
        expect(names).toEqual(MODES.map(mode => mode.name))
    })

    test('doom is slow, low and tolls a bell', () => {
        const bar = composeBar({ bar: 0, mood: mood(-0.9, 0.8) })
        expect(bar.feel).toBe(FEEL_DOOM)
        expect(bar.bpm).toBeLessThan(tempoFor(mood(0.6)))
        expect(bar.events.some(event => event.track === 'bell')).toBe(true)
        expect(bar.events.some(event => event.track === 'hat')).toBe(false)
        const pad = bar.events.filter(event => event.track === 'pad').map(event => event.midi)
        const bright = composeBar({ bar: 0, mood: mood(0.6) }).events.filter(event => event.track === 'pad').map(event => event.midi)
        expect(Math.max(...pad)).toBeLessThan(Math.min(...bright))
    })

    test('whoever benefits carries the tune', () => {
        const [phrase] = analyse('The Artist hereby grants to the Label a perpetual and irrevocable licence.').phrases
        const melody = composeMelody(phrase)
        const theirs = composeBar({ bar: 0, mood: blendMood(null, phrase), melody })
        expect(theirs.events.some(event => event.track === 'them')).toBe(true)
        expect(theirs.events.some(event => event.track === 'you')).toBe(false)
    })

    test('nothing spills out of the bar', () => {
        analyse(preset('social-app')).phrases.forEach((phrase, index) => {
            const melody = composeMelody(phrase)
            for (let phraseBar = 0; phraseBar < 3; ++phraseBar) {
                const { events } = composeBar({ bar: index, phraseBar, mood: blendMood(null, phrase), melody, melodyCursor: phraseBar * 16 })
                events.forEach(event => {
                    expect(event.at).toBeGreaterThanOrEqual(0)
                    expect(event.at + event.length).toBeLessThanOrEqual(16)
                    expect(event.velocity).toBeGreaterThan(0)
                    expect(event.velocity).toBeLessThanOrEqual(1)
                    expect(Number.isInteger(event.midi)).toBe(true)
                })
            }
        })
    })

    test('the same contract always plays the same song', () => {
        const first = arrange(analyse(preset('tenancy')))
        const second = arrange(analyse(preset('tenancy')))
        expect(first).toEqual(second)
    })

    test('the key only moves when the feeling does', () => {
        const happy = blendMood(null, mood(0.3))
        expect(happy.emotion).toBe('happy')
        expect(happy.key).toBe(0)
        // the same feeling again stays put
        const again = blendMood(happy, mood(0.3))
        expect(again.key).toBe(0)
        expect(again.modulated).toBe(false)
        // turning sour takes the song to the relative minor
        const sad = blendMood(blendMood(again, mood(-0.8)), mood(-0.8))
        expect(sad.emotion).toBe('sad')
        expect(sad.key).toBe(-3)
        // calm keeps whatever key it finds itself in
        const calm = blendMood({ ...sad, valence: 0, severity: 0 }, mood(0))
        expect(calm.emotion).toBe('calm')
        expect(calm.key).toBe(-3)
        // and other shades of trouble stay there too, even after the calm
        const worse = blendMood(calm, mood(-0.9, 0.8))
        expect(worse.emotion).toBe('doom')
        expect(worse.key).toBe(-3)
        // but doom out of a clear sky goes a tritone from home, and says it has moved
        const doom = blendMood(happy, mood(-0.9, 0.8))
        expect(doom.key).toBe(-6)
        expect(doom.modulated).toBe(true)
        // and a new key starts on its own key note
        const bar = composeBar({ bar: 3, mood: doom })
        const bass = bar.events.find(event => event.track === 'bass')
        expect(((bass.midi - 50 - doom.key) % 12 + 12) % 12).toBe(0)
    })

    test('the melody and singer follow the key', () => {
        const [phrase] = analyse('You may cancel at any time and we will refund you in full.').phrases
        const melody = composeMelody(phrase)
        const home = composeBar({ bar: 0, mood: { ...blendMood(null, phrase), key: 0 }, melody })
        const away = composeBar({ bar: 0, mood: { ...blendMood(null, phrase), key: 2 }, melody })
        const tune = bar => bar.events.filter(event => event.track === 'you').map(event => event.midi)
        expect(tune(away)).toEqual(tune(home).map(midi => midi + 2))
    })

    test('chords move smoothly instead of jumping in parallel', () => {
        const calm = blendMood(null, mood(0))
        for (let bar = 0; bar < 8; ++bar) {
            const pads = [bar, bar + 1].map(at => composeBar({ bar: at, mood: calm }).events
                .filter(event => event.track === 'pad').map(event => event.midi))
            // every chord sits within an octave
            pads.forEach(pad => expect(Math.max(...pad) - Math.min(...pad)).toBeLessThan(12))
            // and each note of the next chord is a short step from one in this chord
            pads[1].forEach(midi => expect(Math.min(...pads[0].map(other => Math.abs(other - midi)))).toBeLessThanOrEqual(4))
        }
    })

    test('each emotion has its own chord colour and arpeggio', () => {
        const emotions = [mood(0.8), mood(0.3), mood(0), mood(-0.3), mood(-0.8), mood(-0.6, 0.5), mood(-0.9, 0.8)]
            .map(each => blendMood(null, each))
        expect(emotions.map(each => each.emotion)).toEqual(['celebrating', 'happy', 'calm', 'uncertain', 'sad', 'frustrated', 'doom'])
        const arps = emotions.map(each => composeBar({ bar: 0, mood: each }).events.filter(event => event.track === 'arp'))
        // doom has the bell instead
        expect(arps.pop().length).toBe(0)
        arps.forEach(arp => expect(arp.length).toBeGreaterThan(0))
        expect(new Set(arps.map(arp => arp.map(event => `${event.at}:${event.velocity}`).join())).size).toBe(arps.length)
        // celebration piles on a ninth, frustration a flattened fifth
        const pad = each => composeBar({ bar: 0, mood: each }).events.filter(event => event.track === 'pad')
        expect(pad(emotions[0]).length).toBe(5)
        const frustrated = pad(emotions[5]).map(event => event.midi)
        expect(frustrated.some(low => frustrated.some(high => Math.abs(high - low) === 6))).toBe(true)
    })

    test('"provided that" borrows a chord and resolves its suspension', () => {
        const pivot = blendMood(null, mood(0.2, 0, { pivot: true }))
        const pad = composeBar({ bar: 0, phraseBar: 0, mood: pivot }).events.filter(event => event.track === 'pad')
        const tonic = 50 + pivot.key
        // the flattened sixth
        expect(pad.some(event => (event.midi - tonic - 8) % 12 === 0)).toBe(true)
        const fourth = pad.find(event => event.at === 0 && event.length === 8)
        const third = pad.find(event => event.at === 8)
        expect(fourth.midi - third.midi).toBe(1)
    })

    test('the ending resolves for a fair contract and not for a bad one', () => {
        const good = composeEnding({ balance: 0.6 })
        const bad = composeEnding({ balance: -0.7 })
        expect(good.events.some(event => event.track === 'bell')).toBe(false)
        expect(bad.events.filter(event => event.track === 'bell').length).toBeGreaterThan(2)
    })

    test('four-bar sections cycle through statement, development, contrast and return', () => {
        const roles = [0, 8, 16, 24].map(bar => musicForm(bar).role)
        expect(roles).toEqual(['statement', 'development', 'contrast', 'return'])
        expect(musicForm(24).recall).toBe(true)
        expect(musicForm(16).counterLimit).toBe(3)
        expect(musicForm(0, true).counterLimit).toBe(0)
    })

    test('melody leaps recover by step, sad phrases sigh down and uncertain ones avoid the tonic', () => {
        const [bright] = analyse('You will receive a full refund and complete compensation immediately.').phrases
        const brightMelody = composeMelody({ ...bright, emotion: 'celebrating' })
        expect(brightMelody[brightMelody.length - 1].degree).toBe(0)

        const [sad] = analyse('You remain responsible for all losses and expenses incurred.').phrases
        const sadMelody = composeMelody({ ...sad, valence: -0.6, emotion: 'sad' })
        expect(sadMelody[0].degree).toBeGreaterThan(sadMelody[sadMelody.length - 1].degree)

        const [uncertain] = analyse('Terms may be reviewed from time to time by notice.').phrases
        const uncertainMelody = composeMelody({ ...uncertain, valence: -0.25, emotion: 'uncertain' })
        expect(uncertainMelody.every(note => note.degree !== 0)).toBe(true)
        expect(uncertainMelody[uncertainMelody.length - 1].degree).toBe(3)
    })

    test('sad and uncertain chords lean on mid-bar suspensions and cadences resolve on the fourth bar', () => {
        const sad = blendMood(null, mood(-0.6))
        const sadPad = composeBar({ bar: 1, mood: sad }).events.filter(event => event.track === 'pad')
        const sigh = sadPad.find(event => event.at === 0 && event.length === 8)
        const resolved = sadPad.find(event => event.at === 8 && event.length === 8)
        expect(sigh).toBeDefined()
        expect(resolved).toBeDefined()
        expect(sigh.midi).toBeGreaterThan(resolved.midi)

        const uncertain = blendMood(null, mood(-0.25))
        const uncertainPad = composeBar({ bar: 1, mood: uncertain }).events.filter(event => event.track === 'pad')
        expect(uncertainPad.some(event => event.at === 0 && event.length === 8)).toBe(true)
        expect(uncertainPad.some(event => event.at === 8 && event.length === 8)).toBe(true)
    })

    test('contextual countermelodies stay clear of lead attacks and close intervals', () => {
        const lead = [{ midi: 74, at: 0, length: 4 }, { midi: 76, at: 8, length: 4 }]
        const candidates = [
            { midi: 62, at: 0, length: 4, velocity: 0.3 },  // clashes with lead attack at 0
            { midi: 75, at: 2, length: 2, velocity: 0.3 },  // too close in pitch (< 5 semitones) while lead holds
            { midi: 62, at: 4, length: 6, velocity: 0.3 },  // fits in the gap and trims before lead attack at 8
            { midi: 64, at: 12, length: 4, velocity: 0.3 }  // fits after the second lead note
        ]
        const accepted = complementaryNotes(candidates, lead, 4)
        expect(accepted).toEqual([
            { midi: 62, at: 4, length: 3, velocity: 0.3 },
            { midi: 64, at: 12, length: 4, velocity: 0.3 }
        ])
    })

    test('Markov development and rule-150 automata evolve interior notes while anchoring endpoints', () => {
        const motif = [0, 2, 4, 3, 2, 0]
        const plan = developMotif(motif, 4, 42)
        expect(plan.genes[0]).toBe(0)
        expect(plan.genes[plan.genes.length - 1]).toBe(0)
        expect(plan.cells.length).toBe(16)
        expect(nextMusicCells([1, 0, 0, 0], 150)).toEqual([1, 1, 0, 1])
    })

    test('music memory recognises transposed motifs and inverts a bright theme when trouble hits', () => {
        const [promise] = analyse('You may cancel this agreement at any time for a full refund.').phrases
        const [betrayal] = analyse('Provided that the Company may retain all fees and terminate without notice.').phrases
        const shapeA = motifShape(composeMelody(promise))
        const shapeB = motifShape(composeMelody(promise).map(note => ({ ...note, degree: note.degree + 3 })))
        const similarity = motifSimilarity(shapeA, shapeB)
        expect(similarity.score).toBe(1)
        expect(similarity.shared).toEqual(['contour', 'intervals', 'rhythm'])

        const firstMood = blendMood(null, promise)
        const secondMood = blendMood(firstMood, betrayal)
        expect(secondMood.echoMotif).toBeDefined()
        expect(secondMood.echoMotif.family).toBe('bright')

        const upright = restateMotif(shapeA, MODES[5], 62, 0, false)
        const inverted = restateMotif(shapeA, MODES[1], 62, 0, true)
        expect(inverted.length).toBe(upright.length)
        expect(inverted.some((note, i) => i > 0 && Math.sign(note.midi - inverted[0].midi) === -Math.sign(upright[i].midi - upright[0].midi))).toBe(true)
    })
})

describe('midi', () => {
    test('writes a well formed file', () => {
        const bytes = createMidi(analyse(preset('record-deal')))
        const text = (from, length) => String.fromCharCode(...bytes.slice(from, from + length))
        expect(text(0, 4)).toBe('MThd')
        const tracks = (bytes[10] << 8) | bytes[11]
        expect(tracks).toBe(17)
        for (const part of ['First violins', 'Tremolo strings', 'Choir']) {
            expect(Buffer.from(bytes).includes(part)).toBe(true)
        }

        // walk the chunks : every track must be exactly as long as it claims
        let offset = 14
        let found = 0
        while (offset < bytes.length) {
            expect(text(offset, 4)).toBe('MTrk')
            const length = (bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]
            offset += 8 + length
            // each ends with the end of track message
            expect([...bytes.slice(offset - 3, offset)]).toEqual([0xff, 0x2f, 0])
            found++
        }
        expect(offset).toBe(bytes.length)
        expect(found).toBe(tracks)
    })
})
