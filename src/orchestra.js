// Arrange the resolved harmony as a small film orchestra. Working from the
// actual pad notes keeps borrowed chords and mid-bar suspensions intact.
// Time is in sixteenths, as in composer.js. No playback state lives here.

const register = (midi, low) => low + ((midi - low) % 12 + 12) % 12
const PIANO_PATTERNS = {
    celebrating: [0, 2, 4, 6, 8, 10, 12, 14],
    happy: [0, 3, 6, 8, 11, 14],
    calm: [0, 6, 10],
    uncertain: [2, 10],
    sad: [0, 8, 11, 14],
    frustrated: [0, 3, 6, 8, 11, 14],
    doom: [0]
}

// The same little two-note call changes direction and articulation with the
// terms. Each gesture is [onset, destination register, relative emphasis].
// Snap the contour to the sounding harmony, including any borrowed chord.
const VIOLIN = {
    celebrating: [[2, 69, 0.72], [6, 74, 0.92], [10, 81, 1]],
    happy:       [[4, 69, 0.78], [9, 76, 1]],
    calm:        [[6, 72, 0.85], [11, 69, 0.62]],
    uncertain:   [[5, 68, 0.6], [10, 71, 0.9]],
    sad:         [[2, 76, 1], [8, 72, 0.8], [12, 68, 0.58]],
    frustrated:  [[3, 67, 0.7], [6, 70, 1], [12, 65, 0.85]],
    doom:        [[6, 68, 0.88], [12, 61, 0.62]]
}

const nearest = (chord, centre) => chord.map(midi => register(midi, centre - 6))
    .sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre))[0]

export const orchestrate = ({ events, emotion, bar = 0, form = 'statement', length = 16, ending = false }) => {
    const harmony = events.filter(event => event.track === 'pad')
    const bass = events.filter(event => event.track === 'bass')
    const lead = events.filter(event => event.word !== undefined)
    const result = []
    const dark = emotion === 'doom'
    const driving = emotion === 'frustrated' || emotion === 'celebrating'
    // Eight-bar arcs: an intimate opening, a build, a retreat, then a fuller return.
    const depth = ending ? 1.15 : { statement: 0.78, development: 1.08, contrast: 0.55, return: 1 }[form] || 0.78
    const swell = depth * (0.85 + (bar % 4) * 0.05)
    const add = (track, midi, at, duration, velocity, tremolo = false) => {
        const bounded = Math.min(duration, length - at)
        if (at >= 0 && bounded > 0) {
            const event = { track, midi, at, length: bounded, velocity: Math.min(0.85, velocity) }
            if (tremolo) event.tremolo = true
            if (ending && at + bounded === length && ['strings', 'violin', 'cello'].includes(track)) {
                event.diminish = true
            }
            result.push(event)
        }
    }
    const chordAt = at => [...new Set(harmony
        .filter(note => note.at <= at && note.at + note.length > at)
        .map(note => note.midi))].sort((a, b) => a - b)
    const rootAt = at => {
        const sounding = bass.find(note => note.at <= at && note.at + note.length > at)
        return (sounding || bass[0] || harmony[0]).midi
    }
    const changeAfter = at => Math.min(length, ...harmony
        .flatMap(note => [note.at, note.at + note.length]).filter(time => time > at))

    if (!harmony.length) {
        return result
    }

    // One or two inner voices. Prioritise the moving part of a suspension
    // and keep its resolution in the same octave, even across middle C.
    const width = !ending && (form === 'contrast' || (bar % 4 === 0 && !dark)) ? 1 : 2
    const inner = []
    for (const note of [...harmony].sort((a, b) => a.at - b.at || a.length - b.length)) {
        const playing = inner.filter(other => other.at + other.length > note.at)
        if (playing.length >= width) continue
        const previous = inner.filter(other => other.at + other.length === note.at)
        const centre = previous[playing.length]?.midi ?? previous[0]?.midi ?? ((dark ? 53 : 59) + playing.length * 6)
        const midi = register(note.midi, centre - 6)
        inner.push({ ...note, midi })
        add('strings', midi, note.at, note.length, (dark ? 0.48 : 0.36) * swell,
            (dark || emotion === 'frustrated') && playing.length === 1)
    }

    for (let start = 0; start < length; start += 16) {
        const finalBar = ending && start + 16 >= length
        // Rolled piano figures have space between the hands and ease off at
        // word attacks. Doom gets just a low, widely spaced piano strike.
        const pattern = finalBar && emotion === 'happy' ? [0, 2, 4, 6] : PIANO_PATTERNS[emotion]
        pattern.forEach((offset, i) => {
            const at = start + offset
            const chord = chordAt(at)
            if (!chord.length) return
            const index = [0, 2, 1, 3, 2, 1, 3, 2][i] % chord.length
            const midi = register(chord[index], dark ? 36 : 60) + (i === 6 && driving ? 12 : 0)
            const duck = lead.some(note => Math.abs(note.at - at) < 1) ? 0.72 : 1
            const touch = offset % 8 === 0 ? 0.43 : 0.31
            add('piano', midi, at, Math.min(dark ? 12 : 5, changeAfter(at) - at), touch * swell * duck)
        })
        if (!dark && emotion !== 'uncertain') {
            add('piano', register(rootAt(start), 48), start, Math.min(8, changeAfter(start) - start), 0.28 * swell)
        }

        // Let the cello sing in the tenor register. It climbs underneath
        // falling violins and sinks into the low register as they rise.
        const rising = emotion === 'happy' || emotion === 'celebrating'
        const centres = dark ? [43, 37] : rising ? [52, 45] : [46, 53]
        for (let at = start; at < Math.min(length, start + 16);) {
            const second = at >= start + 8
            const end = Math.min(changeAfter(at), start + (second ? 16 : 8))
            const chord = chordAt(at)
            if (chord.length) {
                const midi = nearest(chord, centres[Number(second)])
                add('cello', midi, at, end - at, (second ? 0.46 : 0.57) * swell)
            }
            at = end
        }

        // Leave occasional bars to the cello and piano. On returning, let
        // the violin answer a little higher and linger after the last word.
        if (ending || (form !== 'contrast' && (driving || dark || bar % 4 !== 2))) {
            const call = finalBar && rising ? [[0, 76, 1], [6, 74, 0.78]] : VIOLIN[emotion]
            let previous
            call.forEach(([offset, centre, weight], i) => {
                const at = start + offset
                const chord = chordAt(at)
                if (!chord.length) return
                const target = centre + (form === 'return' && !dark ? 3 : 0)
                let midi = nearest(chord, target)
                if (midi === previous && chord.length > 1) {
                    const direction = Math.sign(centre - call[i - 1][1])
                    midi = nearest(chord.filter(pitch => (pitch - midi) % 12 !== 0), midi + direction * 3)
                }
                previous = midi
                const end = Math.min(start + (call[i + 1]?.[0] ?? 16), changeAfter(at))
                const underWord = lead.some(note => Math.abs(note.at - at) < 2)
                add('violin', midi, at, end - at, weight * swell * (underWord ? 0.41 : 0.59),
                    dark || emotion === 'frustrated' || (emotion === 'uncertain' && i === 1))
            })
        }

        // Deep sub-octave foundation gives doom, grief and tension real physical gravity.
        if (dark || emotion === 'frustrated' || (emotion === 'sad' && form !== 'contrast')) {
            const subRoot = register(rootAt(start), 24)
            add('sub', subRoot, start, Math.min(16, length - start), (dark ? 0.62 : 0.34) * swell)
        }

        // Ethereal choir veil floats above high celebration, grief and cavernous doom.
        if (dark || emotion === 'celebrating' || (emotion === 'sad' && form !== 'contrast')) {
            const chord = chordAt(start)
            if (chord.length) {
                const top = chord[chord.length - 1]
                const base = dark ? 48 : emotion === 'sad' ? 60 : 67
                add('choir', register(top, base), start, Math.min(16, changeAfter(start) - start), (dark ? 0.36 : 0.28) * swell)
                if (chord.length > 1 && (dark || emotion === 'celebrating')) {
                    add('choir', register(chord[0], dark ? 43 : 60), start, Math.min(16, changeAfter(start) - start), 0.24 * swell)
                }
            }
        }

        // Short bows supply propulsion in action scenes, then disappear in
        // the contrast section. Their 3+3+2 accents work against the main beat.
        if (!ending && form !== 'contrast' && (driving || (emotion === 'happy' && form !== 'statement'))) {
            for (let offset = 0; offset < 16; offset += 2) {
                const at = start + offset
                const chord = chordAt(at)
                if (!chord.length) continue
                const midi = register(chord[(offset / 2) % Math.min(3, chord.length)], 55)
                const accent = [0, 6, 12].includes(offset)
                add('spiccato', midi, at, 1, (accent ? 0.43 : 0.27) * swell)
            }
        }

        // Horns and kettle drums are punctuation, not a permanent wall of sound.
        const crest = form !== 'contrast' && (bar % 4 === 3 || (form === 'development' && bar % 4 === 2))
        const heroic = emotion === 'happy' || emotion === 'celebrating' || emotion === 'frustrated'
        if ((heroic && (crest || finalBar)) || dark) {
            const at = start + (dark || finalBar ? 0 : 8)
            const chord = chordAt(at)
            const pitches = [...new Set([chord[0], chord[chord.length - 1]])]
            pitches.forEach(midi => add('horns', register(midi, dark ? 36 : 48), at,
                Math.min(8, changeAfter(at) - at), (dark ? 0.35 : 0.38) * swell))
            const drum = register(rootAt(start), 40)
            // Let the kit play the pickups. The kettle drum answers at
            // the crest, leaving silence between the heavy doom strokes.
            if (!dark || ending || bar % 2 === 0) add('timpani', drum, start, 3, 0.48 * swell)
        }
    }
    return result
}
