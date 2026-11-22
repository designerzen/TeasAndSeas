import { describe, expect, test } from 'vitest'
import { composeBar, composeEnding, blendMood } from '../src/composer'
import { pianoSamples, PIANO_SAMPLE_RATE } from '../src/piano'
import { detectPitch, midiToHz } from '../src/pitch'

const mood = (valence, severity = 0, extra = {}) => blendMood(null, {
    valence, severity, doom: severity >= 0.6, pivot: false, beneficiary: 'neutral', ...extra
})
const notes = (score, track) => score.events.filter(event => event.track === track)

describe('cinematic orchestra', () => {
    test('piano, cello and bowed strings accompany every emotion within score bounds', () => {
        const moods = [mood(0.8), mood(0.3), mood(0), mood(-0.3), mood(-0.8), mood(-0.6, 0.5), mood(-0.9, 0.8)]
        for (const current of moods) {
            for (const bar of [0, 3, 10, 19, 27]) {
                const score = composeBar({ mood: current, bar, phraseBar: 1 })
                for (const track of ['piano', 'cello', 'strings']) {
                    expect(notes(score, track).length).toBeGreaterThan(0)
                }
                score.events.forEach(note => {
                    expect(note.midi).toBeGreaterThanOrEqual(0)
                    expect(note.midi).toBeLessThanOrEqual(127)
                    expect(note.at + note.length).toBeLessThanOrEqual(16)
                    expect(note.velocity).toBeGreaterThan(0)
                    expect(note.velocity).toBeLessThanOrEqual(1)
                })
            }
        }
    })

    test('the orchestra preserves borrowed chords and the timing of their resolutions', () => {
        const score = composeBar({ mood: mood(0.2, 0, { pivot: true }), bar: 0 })
        const pad = notes(score, 'pad')
        const strings = notes(score, 'strings')
        for (const string of strings) {
            expect(pad.some(note => note.at === string.at && note.length === string.length
                && (string.midi - note.midi) % 12 === 0)).toBe(true)
        }
        expect(strings.some(note => note.at === 8)).toBe(true)
        for (const piano of notes(score, 'piano')) {
            expect(pad.some(note => note.at <= piano.at && note.at + note.length > piano.at
                && (piano.midi - note.midi) % 12 === 0)).toBe(true)
            // Do not let a piano figure sustain through an unresolved harmonic change.
            if (piano.at < 8) expect(piano.at + piano.length).toBeLessThanOrEqual(8)
        }
    })

    test('development builds the ensemble and contrast makes space again', () => {
        const current = mood(0.8)
        const opening = composeBar({ mood: current, bar: 3 })
        const development = composeBar({ mood: current, bar: 11 })
        const contrast = composeBar({ mood: current, bar: 19 })
        expect(notes(development, 'strings')[0].velocity).toBeGreaterThan(notes(opening, 'strings')[0].velocity)
        expect(notes(contrast, 'strings')[0].velocity).toBeLessThan(notes(opening, 'strings')[0].velocity)
        for (const track of ['spiccato', 'horns', 'timpani']) {
            expect(notes(development, track).length).toBeGreaterThan(0)
            expect(notes(contrast, track)).toHaveLength(0)
        }
        const quiet = composeBar({ mood: mood(0), bar: 11 })
        expect(notes(quiet, 'horns')).toHaveLength(0)
        expect(notes(quiet, 'spiccato')).toHaveLength(0)
    })

    test('each verdict has an orchestral ending without notes spilling past the final bar', () => {
        for (const balance of [-0.8, 0, 0.8]) {
            const ending = composeEnding({ balance })
            expect(notes(ending, 'piano').length).toBeGreaterThan(0)
            expect(notes(ending, 'strings').length).toBeGreaterThan(0)
            expect(notes(ending, 'cello').length).toBeGreaterThan(0)
            ending.events.forEach(note => expect(note.at + note.length).toBeLessThanOrEqual(ending.bars * 16))
        }
        const unresolved = composeEnding({ balance: 0 })
        expect(notes(unresolved, 'horns')).toHaveLength(0)
    })
})

describe('local piano synthesis', () => {
    const rms = samples => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)

    test('notes have a tuned strike, a decaying body and silent sample boundaries', () => {
        for (const midi of [48, 60, 67]) {
            const samples = pianoSamples(midi)
            expect(samples[0]).toBe(0)
            expect(Math.abs(samples[samples.length - 1])).toBe(0)
            expect(samples.every(value => Number.isFinite(value) && Math.abs(value) <= 0.801)).toBe(true)
            const hz = detectPitch(samples.slice(2205, 11025), PIANO_SAMPLE_RATE)
            expect(Math.abs(12 * Math.log2(hz / midiToHz(midi)))).toBeLessThan(0.15)
            expect(rms(samples.slice(-11025))).toBeLessThan(rms(samples.slice(2205, 11025)) * 0.1)
        }
    })
})
