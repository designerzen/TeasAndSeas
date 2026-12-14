import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { composeBar, composeEnding, EMOTIONS, musicForm } from '../src/composer'
import { DRUM_NOTES, percussionFor } from '../src/percussion'
import { strokeFor } from '../src/drum-kit'
import bank from '../src/assets/percussion.json'

const groove = (emotion, bar, options = {}) => percussionFor({
    emotion, bar, form: musicForm(bar).role, ...options
})
const onsets = (hits, track) => hits.filter(hit => hit.track === track).map(hit => hit.at)

describe('emotional percussion', () => {
    test('each mood has a distinct four-bar rhythm even without the instrument names', () => {
        const cycles = Object.keys(EMOTIONS).map(emotion => {
            const bars = [0, 1, 2, 3].map(bar => [...new Set(groove(emotion, bar).map(hit => hit.at))].join(','))
            expect(new Set(bars).size).toBeGreaterThanOrEqual(3)
            return bars.join('|')
        })
        expect(new Set(cycles).size).toBe(7)
        expect(onsets(groove('frustrated', 0), 'kick')).toEqual([0, 5, 10])
        expect(onsets(groove('celebrating', 0), 'clave')).toEqual([0, 3, 6])
        expect(onsets(groove('celebrating', 1), 'clave')).toEqual([4, 8])
        expect(groove('uncertain', 0).every(hit => hit.at > 0)).toBe(true)
        expect(groove('doom', 0).every(hit => hit.at <= 2 || hit.at >= 10)).toBe(true)
    })

    test('contrast thins the arrangement and development has triplet pickups', () => {
        expect(groove('celebrating', 16).length).toBeLessThan(groove('celebrating', 0).length)
        expect(onsets(groove('celebrating', 8), 'tom')).toEqual([12, 12 + 4 / 3, 12 + 8 / 3])
        expect(groove('happy', 3).some(hit => hit.at > 12)).toBe(true)
        expect(groove('happy', 7).every(hit => hit.at < 12)).toBe(true)
    })

    test('a qualification breaks the groove, a stressed word reshapes the pickup', () => {
        const mood = { valence: 0.3, severity: 0, pivot: true }
        const pivot = composeBar({ bar: 0, mood }).events.filter(event => event.track in DRUM_NOTES)
        expect(pivot.filter(hit => hit.at < 8).map(hit => hit.track)).toEqual(['cymbal', 'rim'])
        const lead = [{ at: 4, accent: true }]
        expect(onsets(groove('frustrated', 0), 'tom')).toContain(3)
        expect(onsets(groove('frustrated', 0, { lead }), 'tom')).not.toContain(3)
        expect(onsets(groove('happy', 0, { lead }), 'slap')).toContain(5.5)
    })

    test('hits stay inside the bar, have a MIDI mapping and never double-trigger', () => {
        for (const emotion of Object.keys(EMOTIONS)) {
            for (let bar = 0; bar < 32; bar++) {
                const notes = groove(emotion, bar, { severity: 1 })
                const valid = notes.every(hit => hit.at >= 0 && hit.at + hit.length <= 16 &&
                    hit.velocity > 0 && hit.velocity <= 1 && Number.isInteger(hit.midi) &&
                    hit.midi === DRUM_NOTES[hit.track] && bank[hit.track])
                expect(valid, emotion + ' bar ' + bar).toBe(true)
                expect(new Set(notes.map(hit => hit.track + '/' + hit.at)).size).toBe(notes.length)
            }
        }
        for (const balance of [-1, 0, 1]) {
            for (const event of composeEnding({ balance }).events.filter(e => e.track in DRUM_NOTES)) {
                expect(event.midi).toBe(DRUM_NOTES[event.track])
            }
        }
    })
})

describe('percussion recordings', () => {
    test('alternate hands and loud strokes select different recordings', () => {
        const snare = (take, velocity) => strokeFor({ track: 'snare', velocity, take }).offset
        expect(new Set([snare(0, 0.2), snare(1, 0.2), snare(0, 0.8), snare(1, 0.8)]).size).toBe(4)
    })

    test('the sample ranges fit the bundled FLAC at its original sample rate', () => {
        const bytes = readFileSync(new URL('../src/assets/percussion.flac', import.meta.url))
        expect(bytes.toString('ascii', 0, 4)).toBe('fLaC')
        // STREAMINFO holds the 20-bit sample rate and 36-bit total sample count.
        const rate = bytes.readUIntBE(18, 3) >>> 4
        const seconds = (bytes.readUIntBE(21, 5) % 2 ** 36) / rate
        let end = 0
        for (const [track, section] of Object.entries(bank)) {
            expect(section.start).toBeCloseTo(end)
            end += section.duration * section.takes.length
            const stroke = strokeFor({ track, velocity: 0.75, midi: 48, take: 3 })
            expect(stroke.offset + stroke.duration).toBeLessThanOrEqual(end + 1e-6)
            expect(stroke.gain * stroke.rate).toBeGreaterThan(0)
        }
        expect(end).toBeCloseTo(seconds, 4)
    })
})
