import { describe, expect, test } from 'vitest'
import { readFileSync } from 'fs'
import { gunzipSync } from 'zlib'
import { detectPitch, midiToHz, hzToMidi } from '../src/pitch'
import { create } from '../src/voices/chimera'
import { arrangeSung } from '../src/singer'
import { analyse } from '../src/analyser'
import { blendMood } from '../src/composer'

const wasm = readFileSync(new URL('../src/assets/chimera.wasm', import.meta.url))
const dictionary = gunzipSync(readFileSync(new URL('../src/assets/cmudict.txt.gz', import.meta.url))).toString('utf8')

const cents = (hz, midi) => Math.abs(hzToMidi(hz) - midi) * 100

describe('Chimera', () => {
    test('sings a word on the note it is asked for', async () => {
        const voice = await create(wasm, dictionary)
        const [low, high] = voice.range('them')
        const midi = Math.round((low + high) / 2)
        const sound = voice.render('agreement', { hz: midiToHz(midi), who: 'them' })
        expect(sound.sampleRate).toBeGreaterThan(8000)
        expect(sound.samples.length / sound.sampleRate).toBeGreaterThan(0.2)
        expect(Math.max(...sound.samples)).toBeGreaterThan(0.3)
        expect(cents(detectPitch(sound.samples, sound.sampleRate), midi)).toBeLessThan(100)
    }, 60000)

    test('can be hurried along and refuses what it cannot say', async () => {
        const voice = await create(wasm, dictionary)
        const normal = voice.render('perpetual', { hz: 130 })
        const fast = voice.render('perpetual', { hz: 130, speed: 2 })
        expect(fast.samples.length).toBeLessThan(normal.samples.length * 0.75)
        expect(voice.render('”', { hz: 130 })).toBe(null)
    }, 60000)

    test('performs a whole phrase of a contract', async () => {
        const voice = await create(wasm, dictionary)
        const analysis = analyse('The tenant shall pay all fees. The landlord may terminate without notice.')
        const phrase = analysis.phrases[0]
        const performance = arrangeSung(voice, phrase, blendMood(null, phrase), 1)
        expect(performance.style).toBe('sung')
        expect(performance.melody.length).toBe(phrase.words.length)
        expect(performance.melody.every(note => note.layers.length > 0)).toBe(true)
    }, 120000)
})
