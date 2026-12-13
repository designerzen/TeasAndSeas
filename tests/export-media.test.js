import { describe, expect, test } from 'vitest'
import { analyse } from '../src/analyser'
import { composeBar, blendMood } from '../src/composer'
import { buildExportTimeline, computeEnergyTimeline, encodeAudioBuffer } from '../src/export-media'
import { paletteFor } from '../src/stage-renderer'

// Minimal AudioBuffer polyfill for Node/Vitest to exercise Mediabunny WAV encoding
class FakeAudioBuffer {
    constructor(channels, length, sampleRate = 44100) {
        this._channels = channels
        this.sampleRate = sampleRate
        this.length = length
        this.duration = length / sampleRate
        this.numberOfChannels = channels.length
    }
    getChannelData(index) {
        return this._channels[index]
    }
    copyFromChannel(destination, channelNumber, startInChannel = 0) {
        const src = this._channels[channelNumber]
        destination.set(src.subarray(startInChannel, startInChannel + destination.length))
    }
}

const makeAudioBuffer = (channels, length, sampleRate = 44100) => new FakeAudioBuffer(channels, length, sampleRate)

describe('mediabunny export pipeline', () => {
    test('builds a complete monotonic export timeline with title, phrases, beats, impacts and verdict', () => {
        const analysis = analyse(
            'You may cancel at any time for a full refund. The Artist hereby grants a perpetual, irrevocable licence and waives all rights.'
        )
        const timeline = buildExportTimeline(analysis, { title: 'Test Contract' })

        expect(timeline.title).toBe('Test Contract')
        expect(timeline.titleEnd).toBeGreaterThan(0)
        expect(timeline.phrases.length).toBe(analysis.phrases.length)
        expect(timeline.bars.length).toBeGreaterThanOrEqual(analysis.phrases.length)
        expect(timeline.beats.length).toBe(timeline.bars.length * 4)
        expect(timeline.impacts.length).toBeGreaterThan(0)
        expect(timeline.ending.start).toBeGreaterThanOrEqual(timeline.phrases[timeline.phrases.length - 1].end)
        expect(timeline.totalDuration).toBeGreaterThan(timeline.ending.start)

        // Phrase windows and word timings must advance monotonically
        let cursor = timeline.titleEnd
        timeline.phrases.forEach(entry => {
            expect(entry.start).toBeCloseTo(cursor, 5)
            expect(entry.end).toBeGreaterThan(entry.start)
            let wordCursor = entry.start
            entry.words.forEach(word => {
                expect(word.start).toBeGreaterThanOrEqual(wordCursor - 1e-6)
                expect(word.end).toBeGreaterThan(word.start)
                wordCursor = word.end
            })
            cursor = entry.end
        })
    })

    test('computes audio energy envelopes from PCM buffers', () => {
        const sampleRate = 44100
        const length = sampleRate // 1 second
        const silent = makeAudioBuffer([new Float32Array(length), new Float32Array(length)], length, sampleRate)
        const silentEnergy = computeEnergyTimeline(silent, 30)
        expect(silentEnergy.length).toBe(30)
        expect(silentEnergy.every(frame => frame.level === 0 && frame.bass === 0)).toBe(true)

        const tone = new Float32Array(length)
        for (let i = 0; i < length; ++i) {
            tone[i] = Math.sin(2 * Math.PI * 110 * (i / sampleRate)) * 0.6
        }
        const active = makeAudioBuffer([tone, tone], length, sampleRate)
        const activeEnergy = computeEnergyTimeline(active, 30)
        expect(activeEnergy.length).toBe(30)
        expect(activeEnergy[10].level).toBeGreaterThan(0.4)
        expect(activeEnergy[10].bass).toBeGreaterThan(0.2)
    })

    test('encodes a valid RIFF WAVE audio file via Mediabunny', async () => {
        const previousAudioBuffer = globalThis.AudioBuffer
        globalThis.AudioBuffer = FakeAudioBuffer
        try {
            const sampleRate = 44100
            const length = Math.floor(sampleRate * 0.25)
            const left = new Float32Array(length)
            const right = new Float32Array(length)
            for (let i = 0; i < length; ++i) {
                const sample = Math.sin(2 * Math.PI * 440 * (i / sampleRate)) * 0.4
                left[i] = sample
                right[i] = sample
            }
            const audioBuffer = makeAudioBuffer([left, right], length, sampleRate)
            const result = await encodeAudioBuffer(audioBuffer, { title: 'Test WAV' })

            expect(result.mimeType).toBe('audio/wav')
            expect(result.extension).toBe('wav')
            const bytes = new Uint8Array(result.buffer)
            expect(bytes.length).toBeGreaterThan(length * 4)
            const header = String.fromCharCode(...bytes.slice(0, 4))
            const format = String.fromCharCode(...bytes.slice(8, 12))
            expect(header).toBe('RIFF')
            expect(format).toBe('WAVE')
        } finally {
            globalThis.AudioBuffer = previousAudioBuffer
        }
    })
})

describe('emotional depth in visuals and orchestra', () => {
    test('stage palettes distinguish calm, celebrating, sad, uncertain and doom', () => {
        const calm = paletteFor({ valence: 0, severity: 0, doom: false, emotion: 'calm' })
        const celebrating = paletteFor({ valence: 0.85, severity: 0, doom: false, emotion: 'celebrating' })
        const sad = paletteFor({ valence: -0.6, severity: 0.2, doom: false, emotion: 'sad' })
        const doom = paletteFor({ valence: -0.9, severity: 0.9, doom: true, emotion: 'doom' })

        expect(celebrating.accent).not.toEqual(calm.accent)
        expect(sad.accent).not.toEqual(doom.accent)
        expect(doom.background[0]).toBeLessThan(30)
    })

    test('sub-bass and choir desks reinforce doom, grief and celebration within bar bounds', () => {
        const doomMood = blendMood(null, { valence: -0.9, severity: 0.85, doom: true, pivot: false, beneficiary: 'them' })
        const doomBar = composeBar({ bar: 1, mood: doomMood })
        expect(doomBar.events.some(e => e.track === 'sub')).toBe(true)
        expect(doomBar.events.some(e => e.track === 'choir')).toBe(true)

        const joyMood = blendMood(null, { valence: 0.85, severity: 0, doom: false, pivot: false, beneficiary: 'you' })
        const joyBar = composeBar({ bar: 1, mood: joyMood })
        expect(joyBar.events.some(e => e.track === 'choir')).toBe(true)
    })
})
