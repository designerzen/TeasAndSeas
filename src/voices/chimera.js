// CHIMERA : a physical model of a throat.
// Air is pushed past simulated vocal folds, through a tract that is reshaped
// for every sound, and out of the lips and nose. Nothing is sampled, so a
// word can be sung on any note at any length, and it sounds like somebody
// singing it. The engine is Rust compiled to a small WebAssembly module
// (https://github.com/jamesondh/chimera-vocal-synth, MIT licence)
//
// It is driven offline here : plan the gestures for a word, schedule them,
// then pull the sound out block by block

import wasmUrl from '../assets/chimera.wasm?url'
import dictionaryUrl from '../assets/cmudict.txt.gz?url'
import { findSound, midiToHz } from '../pitch'
import { speakable } from './speakable'

const SAMPLE_RATE = 24000
const BLOCK = 128
// seconds of silence before the word, and of ring out after it
const LEAD_IN = 0.04
const TAIL = 0.25
// how long a syllable takes at its natural pace
const SYLLABLE_SECONDS = 0.3
const VIBRATO_CENTS = 18
// where the engine keeps the source controls (see the worklet in the repo)
const SOURCE = { f0: 0, pressure: 2, tension: 4, voiced: 10 }
const GESTURE_FIELDS = 8
// the controls a gesture can aim for, in the engine's order
const CONTROLS = [
    'jaw', 'tbX', 'tbY', 'ttX', 'ttY', 'ttCurl', 'root', 'lipAp', 'lipProt', 'lipWidth', 'labiodental',
    'velum', 'larynx', 'epilarynx', 'ventricular', 'lateral', 'dorsum', 'abduction', 'closure', 'breath',
    'f0', 'vibrato'
]
const LABEL_BYTES = 24

// two characters from the casting call
const CHARACTERS = {
    you: { body: { female: 1, child: 0 }, range: [55, 69] },
    them: { body: { female: 0, child: 0 }, range: [38, 52] }
}

const character = who => CHARACTERS[who === 'them' ? 'them' : 'you']

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// the dictionary comes gzipped, though some servers inflate it on the way
const fetchText = async url => {
    const response = await fetch(url)
    if (!response.ok) {
        throw new Error(`${url} : ${response.status}`)
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    }
    return decoder.decode(bytes)
}

export const create = async (wasmSource, dictionarySource) => {
    const bytes = wasmSource || await (await fetch(wasmUrl)).arrayBuffer()
    const { instance } = await WebAssembly.instantiate(bytes, {})
    const x = instance.exports
    const GESTURE_RECORD = x.chimera_gesture_record_size()

    // the engine's own JSON interface, used for everything that is not real time
    const call = (fn, args = {}) => {
        const request = encoder.encode(JSON.stringify({ fn, ...args }))
        const at = x.chimera_alloc(request.length)
        new Uint8Array(x.memory.buffer, at, request.length).set(request)
        const status = x.chimera_call(at, request.length)
        x.chimera_free(at, request.length)
        const reply = JSON.parse(decoder.decode(new Uint8Array(x.memory.buffer, x.chimera_result_ptr(), x.chimera_result_len())))
        if (status !== 0) {
            throw new Error(`Chimera ${fn} : ${reply.error}`)
        }
        return reply
    }

    // without the dictionary it falls back to spelling rules, which is worse but works
    try {
        call('g2pLoad', { text: dictionarySource || await fetchText(dictionaryUrl) })
    } catch (error) {
        console.warn('Chimera is reading by spelling rules only', error)
    }

    // gestures cross into the engine as fixed size records of little endian numbers
    const writeGestures = (at, gestures) => {
        const view = new DataView(x.memory.buffer, at, gestures.length * GESTURE_RECORD)
        const raw = new Uint8Array(x.memory.buffer, at, gestures.length * GESTURE_RECORD)
        gestures.forEach((gesture, i) => {
            const o = i * GESTURE_RECORD
            const head = [gesture.t0, gesture.t1, gesture.rampIn, gesture.rampOut, gesture.strength, gesture.speed, gesture.releaseHold, gesture.tag]
            head.forEach((value, j) => view.setFloat64(o + j * 8, value ?? NaN, true))
            CONTROLS.forEach((key, k) => view.setFloat64(o + GESTURE_FIELDS * 8 + k * 8, gesture.targets[key] ?? NaN, true))
            if (gesture.label === undefined) {
                raw[o + 240] = 255
            } else {
                const label = encoder.encode(gesture.label).slice(0, LABEL_BYTES)
                raw[o + 240] = label.length
                raw.set(label, o + 241)
            }
        })
    }

    const render = (notes, who, bpm) => {
        const { body } = character(who)
        const plan = call('planSong', { notes, options: { body, bpm, t0: LEAD_IN, vibrato: VIBRATO_CENTS } })
        const engine = x.engine_new(SAMPLE_RATE)
        try {
            x.engine_set_body(engine, body.female, body.child)
            const values = new Float64Array(x.memory.buffer, x.engine_values(engine), 32).fill(NaN)
            values[SOURCE.f0] = midiToHz(notes[0].midi)
            values[SOURCE.voiced] = 1
            values[SOURCE.pressure] = 9
            values[SOURCE.tension] = 0.55
            x.engine_set_source(engine)

            writeGestures(x.engine_records(engine), plan.gestures)
            x.engine_schedule(engine, plan.gestures.length, 0, 0)

            const samples = new Float32Array(Math.ceil((plan.end + TAIL) * SAMPLE_RATE))
            for (let at = 0; at < samples.length; at += BLOCK) {
                const size = Math.min(BLOCK, samples.length - at)
                // the memory may have grown, so look again every time
                samples.set(new Float32Array(x.memory.buffer, x.engine_render(engine, size), size), at)
            }
            return samples
        } finally {
            x.engine_free(engine)
        }
    }

    return {
        style: 'sung',

        // the notes that this character can comfortably reach
        range: who => character(who).range,

        //  hz    : the note to sing
        //  speed : 1 is its natural pace, 2 is twice as fast
        render: (text, { hz, speed = 1, who }) => {
            const words = speakable(text)
            if (!words) {
                return null
            }
            let syllables
            try {
                syllables = call('lyricsToSyllables', { text: words, lang: 'en' })
            } catch (error) {
                return null
            }
            if (!Array.isArray(syllables) || !syllables.length) {
                return null
            }

            const midi = Math.round(69 + 12 * Math.log2(hz / 440))
            // one beat a second, so that a length in beats is a length in seconds
            const beats = Math.max(0.06, SYLLABLE_SECONDS / Math.max(0.2, speed))
            let samples
            try {
                samples = render(syllables.map(syl => ({ midi, beats, syl })), who, 60)
            } catch (error) {
                console.warn(error)
                return null
            }

            // the engine is gentle, so bring it up to the level of the others
            let peak = 0
            for (let i = 0; i < samples.length; ++i) {
                peak = Math.max(peak, Math.abs(samples[i]))
            }
            if (peak < 1e-4) {
                return null
            }
            const gain = 0.85 / peak
            for (let i = 0; i < samples.length; ++i) {
                samples[i] *= gain
            }

            const { start, end } = findSound(samples, SAMPLE_RATE)
            if (end <= start) {
                return null
            }
            const sound = samples.slice(start, end)
            return { samples: sound, sampleRate: SAMPLE_RATE, hz: midiToHz(midi) }
        }
    }
}
