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
    const add = (track, midi, at, duration, velocity) => {
        const bounded = Math.min(duration, length - at)
        if (at >= 0 && bounded > 0) {
            result.push({ track, midi, at, length: bounded, velocity: Math.min(0.85, velocity) })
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

    // Violins/violas spread the chord over a wider register. Each voice keeps
    // the exact onset and release of its source, including resolving suspensions.
    harmony.forEach(note => {
        const chord = chordAt(note.at)
        const index = chord.indexOf(note.midi)
        const low = dark ? 48 : 60
        const midi = register(note.midi, low) + (index === chord.length - 1 ? 12 : 0)
        add('strings', midi, note.at, note.length, (dark ? 0.38 : 0.31) * swell)
    })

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

        // Cello supports the low strings rather than copying every bass hit.
        // In restrained moods its second bow answers on a nearby chord tone.
        const bows = dark ? [0] : [0, 8]
        bows.forEach((offset, i) => {
            const at = start + offset
            const chord = chordAt(at)
            if (!chord.length) return
            const midi = register(i && !driving ? chord[0] : rootAt(start), 36)
            add('cello', midi, at, Math.min(dark ? 16 : 8, changeAfter(at) - at), 0.39 * swell)
        })

        // Deep sub-octave foundation gives doom, grief and tension real physical gravity.
        if (dark || emotion === 'frustrated' || (emotion === 'sad' && form !== 'contrast') || (ending && dark)) {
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
            add('timpani', drum, start, 3, 0.48 * swell)
            if (!ending && (driving || dark)) {
                ;[12, 14, 15].forEach((offset, i) => add('timpani', drum, start + offset, 1, (0.22 + i * 0.09) * swell))
            }
        }
    }
    return result
}
