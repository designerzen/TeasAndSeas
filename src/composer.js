// The composer.
// Pure functions that turn a mood into a bar of music. Nothing in here makes
// a sound - the engine plays the notes live and the MIDI export writes the
// very same notes to a file.
//
// Events are { track, midi, at, length, velocity } with time in sixteenths

import { countSyllables } from './text'
import { orchestrate } from './orchestra'

export const SIXTEENTHS = 16

// D is home. The song wanders to other keys as the contract changes its
// mind, and always comes back here for the final word
const ROOT = 50

// ordered from darkest to brightest. each step up raises one note
export const MODES = [
    { name: 'Locrian', steps: [0, 1, 3, 5, 6, 8, 10] },
    { name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
    { name: 'Aeolian', steps: [0, 2, 3, 5, 7, 8, 10] },
    { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
    { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
    { name: 'Ionian', steps: [0, 2, 4, 5, 7, 9, 11] },
    { name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] }
]

const MODE_THRESHOLDS = [-0.7, -0.4, -0.15, 0.05, 0.25, 0.55]

export const modeFor = valence => {
    const index = MODE_THRESHOLDS.findIndex(threshold => valence < threshold)
    return MODES[index < 0 ? MODES.length - 1 : index]
}

// which groove are we in?
export const FEEL_DOOM = 'doom'
export const FEEL_TENSE = 'tense'
export const FEEL_BRIGHT = 'bright'
export const FEEL_CALM = 'calm'

export const feelFor = mood => {
    if (mood.doom) {
        return FEEL_DOOM
    }
    if (mood.severity > 0.25) {
        return FEEL_TENSE
    }
    return mood.valence > 0.15 ? FEEL_BRIGHT : FEEL_CALM
}

// How the contract makes you feel, in finer shades than the groove.
// Each emotion has its own key, chord colour and chord sequence:
//  family      : the key only changes when the feeling moves to another family,
//                so that shades of the same feeling do not keep shifting key
//  key         : where it takes the song, in semitones from home.
//                null stays in whatever key the song is already in
//  colour      : the notes of each chord, as steps up the mode from its root
//  add         : notes that do not belong to the mode, in semitones from the root
//  progression : the chords, as steps up the mode from the key note
// These are choices made for this song, not rules about how keys feel
export const EMOTIONS = {
    // up a tone, the lift at the end of a pop song. ninth chords
    celebrating: { family: 'bright', key: 2, colour: [0, 2, 4, 6, 8], progression: [0, 4, 5, 3, 0, 4, 3, 4] },
    // home, with an added ninth
    happy: { family: 'bright', key: 0, colour: [0, 2, 4, 8], progression: [0, 5, 3, 4, 0, 5, 1, 4] },
    // wherever we are, softened by sevenths
    calm: { family: 'still', key: null, colour: [0, 2, 4, 6], progression: [0, 3, 5, 3, 0, 3, 1, 4] },
    // the dominant, a question waiting for an answer. suspended chords that
    // never touch the key note
    uncertain: { family: 'troubled', key: -5, colour: [0, 3, 4, 6], progression: [3, 4, 3, 1, 3, 4, 5, 4] },
    // the relative minor
    sad: { family: 'troubled', key: -3, colour: [0, 2, 4, 6], progression: [0, 5, 2, 6, 0, 5, 3, 4] },
    // further down and further out. every chord has a flattened fifth in it
    frustrated: { family: 'troubled', key: -4, colour: [0, 2, 6], add: [6], progression: [0, 1, 0, 1, 5, 6, 4, 4] },
    // a tritone from home, as far away as music goes, unless trouble has
    // already taken us somewhere. clusters
    doom: { family: 'troubled', key: -6, colour: [0], add: [1, 6], progression: [0, 0, 1, 0, 0, 0, 4, 1] }
}

export const emotionFor = mood => {
    if (mood.doom) {
        return 'doom'
    }
    if (mood.uncertainty > 0.4) return 'uncertain'
    if (mood.severity > 0.25) {
        return mood.valence < -0.15 || mood.severity > 0.45 ? 'frustrated' : 'uncertain'
    }
    if (mood.valence > 0.55) {
        return 'celebrating'
    }
    if (mood.valence > 0.15) {
        return 'happy'
    }
    if (mood.valence < -0.4) {
        return 'sad'
    }
    return mood.valence < -0.15 ? 'uncertain' : 'calm'
}

// keys are kept within a tritone of home so the register never runs away
const normaliseKey = key => ((key + 6) % 12 + 12) % 12 - 6

// the key note of the key the mood is in
export const tonicFor = mood => ROOT + (mood.key || 0)

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
export const keyName = mood => NOTE_NAMES[tonicFor(mood) % 12]

export const tempoFor = mood => {
    switch (feelFor(mood)) {
        // doom does not hurry
        case FEEL_DOOM: return 60
        case FEEL_TENSE: return Math.round(108 + (mood.severity - 0.25) * 60)
        case FEEL_BRIGHT: return Math.round(94 + mood.valence * 18)
    }
    return 86
}

export const degreeToMidi = (mode, degree, base = ROOT) => {
    const step = Math.round(degree)
    const octave = Math.floor(step / 7)
    return base + octave * 12 + mode.steps[step - octave * 7]
}

// move a note into the octave that starts at low
const fold = (midi, low) => low + ((midi - low) % 12 + 12) % 12

// Spread the chord around a centre note, each note in the octave nearest to
// it. Successive chords then share notes and move by step instead of
// jumping about in parallel, as a choir or a pianist would
const voice = (tones, centre) => [...new Set(tones.map(midi => fold(midi, centre - 6)))].sort((a, b) => a - b)

// the notes of the chord built on a step of the mode
const chordTones = (mode, tonic, root, emotion) => {
    const { colour, add = [] } = EMOTIONS[emotion]
    const bottom = degreeToMidi(mode, root, tonic)
    return [...colour.map(step => degreeToMidi(mode, root + step, tonic)), ...add.map(semitones => bottom + semitones)]
}

// a small deterministic random number so that the same contract
// always plays the same song
const chance = seed => {
    let t = (seed + 0x6D2B79F5) | 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// Seeded PRNG stream adapted from Inclusive City's MusicRandom.
// All draws belong to a bar or phrase, never the clock or call order
const createRandom = seed => {
    let state = seed | 0
    const uniform = () => {
        state = (state + 0x6D2B79F5) | 0
        let t = Math.imul(state ^ (state >>> 15), state | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const weighted = (choices, weights) => {
        let threshold = uniform() * weights.reduce((sum, weight) => sum + weight, 0)
        for (let i = 0; i < choices.length; ++i) {
            threshold -= weights[i]
            if (threshold < 0) {
                return choices[i]
            }
        }
        return choices[choices.length - 1]
    }
    return { uniform, weighted }
}

// Four-bar sections form a repeating 32-bar statement / development /
// contrast / return cycle, adapted from Inclusive City's MusicForm
const FORM_ROLES = ['statement', 'development', 'contrast', 'return']
const FORM_DENSITY = { statement: 0.8, development: 1, contrast: 0.45, return: 0.65, cadence: 0 }

export const musicForm = (bar, cadence = false) => {
    const section = Math.max(0, Math.floor(bar / 4))
    const role = cadence ? 'cadence' : FORM_ROLES[Math.floor(section / 2) % 4]
    return {
        role,
        section,
        density: FORM_DENSITY[role],
        recall: role === 'return',
        counterLimit: role === 'cadence' ? 0 : role === 'contrast' ? 3 : 6
    }
}

// Elementary binary cellular automaton (rule 150) on a circular
// sixteenth-note grid, adapted from Inclusive City's MusicDevelopment
export const nextMusicCells = (cells, rule = 150) => cells.map((_, i) => {
    const neighbourhood = cells[(i + cells.length - 1) % cells.length] * 4
        + cells[i] * 2
        + cells[(i + 1) % cells.length]
    return (rule >>> neighbourhood) & 1
})

const cellsForSection = (section, seed = 1) => {
    const random = createRandom(seed ^ 0x51ED270B)
    let cells = Array.from({ length: SIXTEENTHS }, () => Number(random.uniform() < 0.4))
    cells[0] = 1
    for (let i = 0; i < (section % 32); ++i) {
        cells = nextMusicCells(cells, 150)
    }
    if (!cells.some(Boolean)) {
        cells[0] = 1
    }
    return cells
}

// First-order Markov chain and bounded evolutionary search over a phrase's
// motif degrees, adapted from Inclusive City's MusicDevelopment.
// Opening and closing degrees stay anchored while interior notes evolve
export const developMotif = (degrees, section, seed = 1) => {
    const original = degrees.slice(0, 16).map(d => Math.max(-4, Math.min(12, Math.round(d))))
    if (original.length < 3 || section < 1) {
        return { genes: original, cells: cellsForSection(section, seed) }
    }
    const generation = Math.max(0, Math.min(12, Math.floor(section)))
    const states = [...new Set(original)].sort((a, b) => a - b)
    const transitions = new Map()
    for (let i = 1; i < original.length; ++i) {
        const from = original[i - 1]
        const to = original[i]
        const row = transitions.get(from) || new Map()
        row.set(to, (row.get(to) || 0) + 1)
        transitions.set(from, row)
    }
    const nextDegree = (from, random) => {
        const row = transitions.get(from)
        return random.weighted(states, states.map(to => (row && row.get(to) || 0) * 3 + 1 / (1 + Math.abs(to - from))))
    }
    const random = createRandom(seed)
    const targetNovelty = 0.15 + generation * 0.025
    const fitness = genes => {
        const novelty = genes.filter((gene, i) => gene !== original[i]).length / genes.length
        let leaps = 0
        let drift = 0
        for (let i = 0; i < genes.length; ++i) {
            if (i > 0) {
                leaps += Math.max(0, Math.abs(genes[i] - genes[i - 1]) - 3)
            }
            drift += Math.abs(genes[i] - original[i])
        }
        return 10 - Math.abs(novelty - targetNovelty) * 6 - leaps / genes.length - (drift / genes.length) * 0.15
    }
    const mutate = (parent, probability) => parent.map((gene, i) =>
        i > 0 && i < parent.length - 1 && random.uniform() < probability
            ? nextDegree(parent[i - 1], random)
            : gene
    )
    let population = [original, ...Array.from({ length: 7 }, () => mutate(original, 0.35))]
    for (let epoch = 0; epoch <= generation; ++epoch) {
        population.sort((a, b) => fitness(b) - fitness(a))
        if (epoch === generation) {
            break
        }
        const parents = population.slice(0, 3)
        population = [population[0], ...Array.from({ length: 7 }, () => {
            const a = random.weighted(parents, [4, 2, 1])
            const b = random.weighted(parents, [4, 2, 1])
            const split = 1 + Math.floor(random.uniform() * Math.max(1, original.length - 2))
            return mutate(a.map((gene, i) => i < split ? gene : b[i]), 0.2 + epoch * 0.015)
        })]
    }
    return { genes: population[0], cells: cellsForSection(section, seed) }
}

// Contextual accompaniment adapted from Inclusive City's MusicForm:
// leave room around lead attacks, avoid close simultaneous pitches (< 5 semitones),
// trim before the next lead attack and stay inside the bar
export const complementaryNotes = (candidates, lead, limit = 6) => {
    const guard = 1
    const result = []
    const sorted = [...candidates].sort((a, b) => a.at - b.at).slice(0, 12)
    for (let i = 0; i < sorted.length; ++i) {
        const note = sorted[i]
        if (result.length >= Math.min(6, limit)) {
            break
        }
        if (note.at < 0 || note.at >= SIXTEENTHS || note.length <= 0) {
            continue
        }
        let finish = Math.min(SIXTEENTHS, note.at + note.length)
        for (let j = 0; j < lead.length; ++j) {
            if (lead[j].at > note.at) {
                finish = Math.min(finish, lead[j].at - guard)
            }
        }
        if (finish - note.at < guard) {
            continue
        }
        const clashes = lead.some(melody =>
            Math.abs(melody.at - note.at) < guard
            || (melody.at < finish && melody.at + melody.length > note.at && Math.abs(melody.midi - note.midi) < 5)
        )
        if (clashes || result.some(previous => previous.at + previous.length > note.at)) {
            continue
        }
        result.push({ ...note, length: finish - note.at })
    }
    return result
}

// Music memory adapted from Inclusive City's MusicMemory (Anstis, ISMIR 2026):
// earlier clauses leave a transposition-invariant motif shape that later clauses
// can answer or invert when the contract changes heart
export const motifShape = melody => {
    if (!melody || melody.length < 3) {
        return null
    }
    const onsets = []
    const durations = []
    const degrees = []
    let cursor = 0
    for (let i = 0; i < melody.length && cursor < SIXTEENTHS; ++i) {
        onsets.push(cursor)
        const duration = Math.max(1, Math.min(SIXTEENTHS - cursor, melody[i].length))
        durations.push(duration)
        degrees.push(melody[i].degree)
        cursor += melody[i].length
    }
    if (degrees.length < 3) {
        return null
    }
    return {
        intervals: degrees.slice(1).map((degree, i) => degree - degrees[i]),
        onsets,
        durations
    }
}

export const motifSimilarity = (a, b) => {
    if (!a || !b || !a.intervals.length || !b.intervals.length) {
        return { score: 0, shared: [] }
    }
    const steps = Math.max(a.intervals.length, b.intervals.length)
    const common = Math.min(a.intervals.length, b.intervals.length)
    let contour = 0
    let exact = 0
    for (let i = 0; i < common; ++i) {
        if (Math.sign(a.intervals[i]) === Math.sign(b.intervals[i])) {
            contour++
        }
        if (a.intervals[i] === b.intervals[i]) {
            exact++
        }
    }
    const grid = new Set(a.onsets)
    const aspects = {
        contour: contour / steps,
        intervals: exact / steps,
        rhythm: b.onsets.filter(onset => grid.has(onset)).length / Math.max(a.onsets.length, b.onsets.length)
    }
    return {
        score: aspects.contour * 0.3 + aspects.intervals * 0.4 + aspects.rhythm * 0.3,
        shared: Object.keys(aspects).filter(aspect => aspects[aspect] >= 0.75)
    }
}

// Restate a remembered motif in the current mode and key, optionally inverting
// its intervals when a bright promise turns dark
export const restateMotif = (shape, mode, base, anchorDegree = 0, invert = false, velocity = 0.28) => {
    if (!shape || !shape.onsets || !shape.onsets.length) {
        return []
    }
    let degree = anchorDegree
    return shape.onsets.map((onset, i) => {
        if (i > 0) {
            degree = Math.max(-4, Math.min(9, degree + (invert ? -shape.intervals[i - 1] : shape.intervals[i - 1])))
        }
        const next = i + 1 < shape.onsets.length ? shape.onsets[i + 1] : SIXTEENTHS
        const length = Math.max(1, Math.min(shape.durations[i], next - onset, SIXTEENTHS - onset))
        return {
            midi: degreeToMidi(mode, degree, base),
            at: onset,
            length,
            velocity
        }
    }).filter(note => note.at >= 0 && note.at + note.length <= SIXTEENTHS && note.length > 0)
}

// the arpeggio : how each emotion breaks up its chord, evolving across the phrase
const arpeggiate = (emotion, tones, add, bar = 0, phraseBar = 0) => {
    const count = tones.length
    const upAndDown = [...tones, ...tones.slice(1, -1).reverse()]
    const lift = (bar + phraseBar) % 2 === 1
    switch (emotion) {
        case 'celebrating':
            // a torrent of sixteenths up and down the chord, cresting an octave higher on alternate bars
            for (let i = 0; i < 16; ++i) {
                const pitch = upAndDown[i % upAndDown.length] + (lift && i >= 8 && i <= 12 ? 12 : 0)
                const accent = i % 4 === 0 ? 0.38 : i % 4 === 2 ? 0.28 : 0.22
                add('arp', pitch, i, 1, accent)
            }
            break
        case 'happy':
            // buoyant broken-chord eighths with a dancing turn at the end of odd bars
            for (let i = 0; i < 8; ++i) {
                const index = lift ? [0, 2, 1, 2, 3, 2, 1, 2][i] % count : i % count
                add('arp', tones[index], i * 2, 2, i % 2 ? 0.22 : 0.31)
            }
            break
        case 'calm':
            // a slow fall, one note a beat, breathing gently up on alternate bars
            for (let i = 0; i < 4; ++i) {
                const index = lift && i === 3 ? 0 : count - 1 - i % count
                add('arp', tones[index], i * 4, 4, 0.2)
            }
            break
        case 'uncertain':
            // hesitant off-beat pulses that pace between the upper suspended notes
            for (let i = 0; i < 4; ++i) {
                const note = tones[count - 1 - (lift && i % 2 ? Math.min(1, count - 1) : 0)]
                add('arp', note, i * 4 + 2, 2, 0.18)
            }
            break
        case 'sad':
            // a sigh in the second half of the bar, falling and fading like a pianto figure
            if (lift) {
                add('arp', tones[count - 1], 0, 4, 0.16)
            }
            for (let i = 0; i < 4; ++i) {
                add('arp', tones[count - 1 - i % count], 8 + i * 2, 2, 0.24 - i * 0.03)
            }
            break
        case 'frustrated':
            // the bottom notes nagging in sixteenths, with a 3-against-4 cross-rhythm when tension builds
            for (let i = 0; i < 16; ++i) {
                const index = lift && i >= 12 ? (i + 1) % Math.min(3, count) : i % 2
                const velocity = i % 4 === 0 ? 0.3 : lift && i % 3 === 0 ? 0.26 : 0.18
                add('arp', tones[index], i, 1, velocity)
            }
            break
    }
}

// Every phrase gets its own tune. Music theory shapes the intervals, prosody
// and cadence: joy leaps up in fifths and sixths with gap-fill recovery, grief
// sighs downward in pianto steps, frustration thrusts against a ceiling, and
// uncertainty hovers on suspended degrees without touching home
export const composeMelody = phrase => {
    const emotion = phrase.emotion || emotionFor(phrase)
    const count = phrase.words.length
    // sad phrases start high so they can sigh down; uncertain ones start off-centre
    let degree = emotion === 'sad' ? 4 : emotion === 'uncertain' ? 3 : phrase.pivot ? 2 : 0
    let lastStep = 0

    const notes = phrase.words.map((word, index) => {
        const syllables = countSyllables(word.norm)
        const breath = /[.,;:!?]["”’)\]]*$/.test(word.text) ? 2 : 0
        const charged = Math.abs(word.score) > 0.8 || !!word.trigger
        const length = (syllables > 2 || (charged && syllables > 1) ? 4 : 2) + breath
        const wobble = (word.norm.charCodeAt(0) + word.norm.length) % 3 - 1
        const progress = count > 1 ? index / (count - 1) : 0

        if (index > 0) {
            let step
            // gap-fill : a wide leap is answered by a step back in the opposite direction
            if (Math.abs(lastStep) >= 3 && Math.abs(word.score) < 0.8) {
                step = -Math.sign(lastStep)
            } else if (word.score > 0.4) {
                // good words leap upward by consonant thirds, fourths or fifths
                step = word.score > 1.5 ? (emotion === 'celebrating' ? 4 : 3) : 2
            } else if (word.score < -0.4) {
                // bad words plunge or sigh downward
                step = word.trigger || word.score < -1.5 ? -3 : -2
            } else {
                // neutral words follow the emotional arch of the phrase
                switch (emotion) {
                    case 'celebrating':
                    case 'happy':
                        step = progress < 0.65 ? Math.max(0, wobble + 1) : wobble - 1
                        break
                    case 'sad':
                        // pianto : a gentle downward pull
                        step = wobble <= 0 ? -1 : 1
                        break
                    case 'frustrated':
                        // angular, restless motion
                        step = index % 2 ? 2 : -2
                        break
                    case 'doom':
                        // heavy semitone/step creep around the bottom of the scale
                        step = degree > 0 ? -1 : wobble === 1 ? 1 : 0
                        break
                    case 'uncertain':
                        // paces around the suspended 2nd, 4th and 5th without landing on 0
                        step = wobble === 0 ? (index % 2 ? 1 : -1) : wobble
                        break
                    default:
                        step = wobble
                }
            }
            const low = emotion === 'doom' ? -4 : -3
            const high = emotion === 'celebrating' ? 10 : emotion === 'doom' ? 4 : 9
            degree = Math.max(low, Math.min(high, degree + step))
            if (emotion === 'uncertain' && degree === 0) {
                degree = step >= 0 ? 1 : 3
            }
            lastStep = step
        }
        return { degree, length, accent: Math.abs(word.score) > 1 || !!word.trigger }
    })

    // CADENCE : the last two notes seal the emotional meaning of the phrase
    const last = notes[notes.length - 1]
    const penultimate = notes.length > 1 ? notes[notes.length - 2] : null
    if (phrase.valence > 0.15) {
        // authentic cadence : step cleanly onto home from the leading tone or supertonic
        if (penultimate && penultimate.degree === 0) {
            penultimate.degree = emotion === 'celebrating' ? 4 : 1
        }
        last.degree = 0
    } else if (phrase.valence < -0.15) {
        // half or Phrygian cadence : left hanging a step above or on the suspended fourth
        if (penultimate && penultimate.degree === 1) {
            penultimate.degree = emotion === 'sad' ? 2 : 4
        }
        last.degree = emotion === 'uncertain' ? 3 : 1
    }
    last.length += 2
    return notes
}

const DRUMS = {
    [FEEL_DOOM]: { kick: [[0, 1], [10, 0.5], [15, 0.4]], snare: [[8, 1]], hat: [] },
    [FEEL_TENSE]: {
        kick: [[0, 1], [3, 0.7], [6, 0.8], [10, 0.9], [13, 0.6]],
        snare: [[4, 0.9], [12, 0.9]],
        hat: [...Array(16)].map((_, i) => [i, i % 2 ? 0.25 : 0.5])
    },
    [FEEL_BRIGHT]: {
        kick: [[0, 0.9], [8, 0.8], [10, 0.5]],
        snare: [[4, 0.6], [12, 0.6]],
        hat: [...Array(8)].map((_, i) => [i * 2, i % 2 ? 0.5 : 0.3])
    },
    [FEEL_CALM]: { kick: [[0, 0.6]], snare: [], hat: [[4, 0.25], [12, 0.25]] }
}

// Keep the full harmony in the score. Where the violas already sustain
// a pitch, let them carry it alone instead of allocating another synth.
const addOrchestra = (events, options) => {
    const orchestra = orchestrate({ events, ...options })
    const strings = orchestra.filter(event => event.track === 'strings')
    for (const event of events) {
        if (event.track === 'pad' && strings.some(bow => bow.at === event.at &&
            bow.length === event.length && (bow.midi - event.midi) % 12 === 0)) {
            event.bowed = true
        }
    }
    events.push(...orchestra)
}

// One bar of music for the mood.
//  bar          : bar number since the song began (drives the chord sequence)
//  phraseBar    : bar number since this phrase began
//  melody       : notes from composeMelody for the phrase being spoken
//  melodyCursor : where we got to in the melody, in sixteenths
//  repeat       : whether the tune comes round again once it has finished.
//                 an instrument can play it all day, but a voice singing the
//                 words only gets to say them once
export const composeBar = ({ bar, phraseBar = 0, mood, melody = [], melodyCursor = 0, repeat = true }) => {
    const mode = modeFor(mood.valence)
    const feel = feelFor(mood)
    const form = musicForm(bar)
    const events = []
    const add = (track, midi, at, length, velocity, word) => events.push(
        word === undefined ? { track, midi, at, length, velocity } : { track, midi, at, length, velocity, word }
    )

    // HARMONY : each emotion has its own chords, voice-leading and key. A song
    // that has just changed key starts by planting its feet on the new key note
    const emotion = mood.emotion || emotionFor(mood)
    const tonic = tonicFor(mood)
    const { progression } = EMOTIONS[emotion]
    const isDoom = feel === FEEL_DOOM
    const isPivot = mood.pivot && phraseBar === 0
    const chord = isPivot ? 5
        : mood.modulated && phraseBar === 0 && emotion !== 'uncertain' ? 0
        : progression[bar % progression.length]
    const nextChord = progression[(bar + 1) % progression.length]
    // doom sits an octave down in the mud
    const centre = isDoom ? ROOT - 3 : ROOT + 9
    // the chords swell across the phrase and breathe during contrast sections
    const formBreath = form.role === 'contrast' ? 0.88 : form.role === 'development' ? 1.06 : 1
    const padLevel = Math.min(1, (0.3 + mood.severity * 0.3) * (1 + Math.min(phraseBar, 3) * 0.05) * formBreath)
    let tones
    if (isPivot) {
        // "provided that..." pulls the rug with a chord borrowed from the minor :
        // the flattened sixth, its fourth sinking onto the third halfway through
        const third = voice([tonic + 12], centre)[0]
        tones = voice([tonic + 8, tonic + 12, tonic + 15], centre)
        tones.filter(midi => midi !== third).forEach(midi => add('pad', midi, 0, 16, padLevel))
        add('pad', third + 1, 0, 8, padLevel)
        add('pad', third, 8, 8, padLevel)
    } else {
        tones = voice(chordTones(mode, tonic, chord, emotion), centre)
        if (emotion === 'sad' && (bar > 0 || phraseBar > 0)) {
            // a weeping 4-3 or 6-5 appoggiatura that sighs onto the chord tone at half bar
            const target = voice([degreeToMidi(mode, chord + 2, tonic)], centre)[0]
            const sigh = voice([degreeToMidi(mode, chord + 3, tonic)], centre)[0]
            if (sigh > target && !tones.includes(sigh)) {
                tones.filter(midi => midi !== target).forEach(midi => add('pad', midi, 0, 16, padLevel))
                add('pad', sigh, 0, 8, padLevel)
                add('pad', target, 8, 8, Math.max(0.15, padLevel - 0.05))
            } else {
                tones.forEach(midi => add('pad', midi, 0, 16, padLevel))
            }
        } else if (emotion === 'uncertain' && (bar > 0 || phraseBar > 0)) {
            // suspended fourth wavers to the suspended second without ever finding the third
            const fourth = voice([degreeToMidi(mode, chord + 3, tonic)], centre)[0]
            const second = voice([degreeToMidi(mode, chord + 1, tonic)], centre)[0]
            if (fourth !== second && !tones.includes(second)) {
                tones.filter(midi => midi !== fourth).forEach(midi => add('pad', midi, 0, 16, padLevel))
                add('pad', fourth, 0, 8, padLevel)
                add('pad', second, 8, 8, padLevel)
            } else {
                tones.forEach(midi => add('pad', midi, 0, 16, padLevel))
            }
        } else if ((emotion === 'celebrating' || emotion === 'happy') && bar % 4 === 3 && chord === 4) {
            // cadential V7sus4 -> V7 turnaround at the end of a four-bar section
            const third = voice([degreeToMidi(mode, chord + 2, tonic)], centre)[0]
            const fourth = voice([degreeToMidi(mode, chord + 3, tonic)], centre)[0]
            if (fourth > third && !tones.includes(fourth)) {
                tones.filter(midi => midi !== third).forEach(midi => add('pad', midi, 0, 16, padLevel))
                add('pad', fourth, 0, 8, padLevel)
                add('pad', third, 8, 8, padLevel)
            } else {
                tones.forEach(midi => add('pad', midi, 0, 16, padLevel))
            }
        } else {
            tones.forEach(midi => add('pad', midi, 0, 16, padLevel))
        }
    }

    // ARPEGGIO : the same chord an octave up, broken into an evolving pattern
    arpeggiate(emotion, tones.map(midi => midi + 12), add, bar, phraseBar)

    // BASS : kept between D1 and C#2 whatever the key, with counterpoint for each emotion
    const low = ROOT - 24
    const bassTonic = fold(tonic, low)
    const bassRoot = isPivot ? fold(tonic + 8, low) : fold(degreeToMidi(mode, chord, tonic), low)
    const bassFifth = bassRoot + 7
    const nextRoot = fold(degreeToMidi(mode, nextChord, tonic), low)
    switch (feel) {
        case FEEL_DOOM:
            // a drone anchored to the key note, with a low tritone undertow on later bars
            if (phraseBar > 0 && bar % 2 === 1) {
                add('bass', bassTonic, 0, 12, 1)
                add('bass', bassTonic + 6, 12, 4, 0.85)
            } else {
                add('bass', bassTonic, 0, 16, 1)
            }
            break
        case FEEL_TENSE: {
            // frustration sits on a pedal : the chords move but the bass will not let go
            const pedal = emotion === 'frustrated' ? bassTonic : bassRoot
            for (let i = 0; i < 8; ++i) {
                const thrust = emotion === 'frustrated' && i === 7 && bar % 2 === 1 ? pedal + 1 : pedal
                add('bass', thrust, i * 2, 2, i % 4 === 0 ? 0.9 : 0.6)
            }
            break
        }
        case FEEL_BRIGHT: {
            // walks into the next chord from a semitone below, with an octave bounce in celebration
            add('bass', bassRoot, 0, 3, 0.8)
            if (emotion === 'celebrating' && bar % 2 === 1) {
                add('bass', bassRoot + 12, 4, 2, 0.65)
            }
            add('bass', bassFifth, 6, 2, 0.6)
            add('bass', bassRoot, 8, 3, 0.8)
            add('bass', nextRoot === bassRoot ? bassFifth : nextRoot - 1, 14, 2, 0.6)
            break
        }
        default:
            if (emotion === 'sad') {
                // lament bass : long mournful root with a sighing step into the next chord
                const step = nextRoot === bassRoot ? bassFifth : nextRoot > bassRoot ? bassRoot + 2 : Math.max(low, bassRoot - 1)
                add('bass', bassRoot, 0, 12, 0.65)
                add('bass', step, 12, 4, 0.45)
            } else if (emotion === 'uncertain') {
                // hesitates on beat 1 and leans on the fifth
                add('bass', bassRoot, 0, 6, 0.5)
                add('bass', bassFifth, 6, 6, 0.55)
                add('bass', nextRoot === bassRoot ? bassRoot : bassFifth, 12, 4, 0.45)
            } else {
                add('bass', bassRoot, 0, 8, 0.6)
                add('bass', bar % 2 ? bassFifth : bassRoot, 8, 8, 0.5)
            }
    }

    // DRUMS : with cellular-automaton ghost notes and four-bar turnarounds
    const intimate = emotion === 'sad' || (emotion === 'calm' && bar % 4 < 2)
    const drums = intimate || (form.role === 'contrast' && !isDoom) ? {} : DRUMS[feel]
    Object.keys(drums).forEach(drum => {
        drums[drum].forEach(([at, velocity]) => add(drum, 0, at, 1, velocity))
    })
    if (drums.kick && feel !== FEEL_CALM && chance(bar * 7 + 3) > 0.6) {
        add('kick', 0, 14, 1, 0.4)
    }
    if (drums.snare && bar % 4 === 3 && feel !== FEEL_DOOM && feel !== FEEL_CALM) {
        add('snare', 0, 14, 1, 0.5)
        add('snare', 0, 15, 1, 0.7)
    }

    // the bell tolls as each exploitative phrase begins, and echoes every two bars in deep doom
    if (isDoom && phraseBar === 0) {
        add('bell', tonic - 12, 0, 16, 1)
        add('bell', tonic - 6, 0, 16, 0.7)
    } else if (isDoom && phraseBar > 0 && phraseBar % 2 === 0) {
        add('bell', tonic - 12, 0, 12, 0.65)
    }

    // MELODY & CONTEXTUAL COUNTERMELODY : whoever is winning gets to sing
    //  you  - high and clear
    //  them - low and brassy
    if (melody.length) {
        const track = mood.beneficiary === 'them' ? 'them' : 'you'
        const base = track === 'them' ? tonic : tonic + 24
        const level = mood.beneficiary === 'neutral' ? 0.3 : 0.55 + mood.severity * 0.35
        const degrees = melody.map(note => note.degree)
        const plan = developMotif(degrees, form.section + phraseBar, bar * 31 + phraseBar * 17 + melody.length)
        // a short rest before the tune comes round again
        const loop = melody.reduce((sum, note) => sum + note.length, 0) + 4
        let position = repeat ? -(melodyCursor % loop) : -melodyCursor
        const leadNotes = []
        do {
            melody.forEach((note, index) => {
                if (position >= 0 && position < SIXTEENTHS) {
                    const length = Math.min(note.length, SIXTEENTHS - position)
                    // on later instrumental bars, evolve interior melody degrees via the Markov-genetic plan
                    const evolved = repeat && phraseBar > 0 && !form.recall && index > 0 && index < melody.length - 1
                        && plan.cells[position % SIXTEENTHS]
                        ? plan.genes[index % plan.genes.length]
                        : note.degree
                    const midi = degreeToMidi(mode, evolved, base)
                    const velocity = note.accent ? Math.min(1, level + 0.2) : level
                    // each note knows which word it belongs to so that a voice can sing along
                    add(track, midi, position, length, velocity, index)
                    leadNotes.push({ midi, at: position, length, velocity })

                    // vocal/lead duet harmony on accented words
                    if (note.accent && (emotion === 'celebrating' || emotion === 'happy')) {
                        const harmonyMidi = degreeToMidi(mode, evolved + (emotion === 'celebrating' ? 2 : -2), base)
                        if (harmonyMidi !== midi) {
                            add(track, harmonyMidi, position, length, Math.min(1, velocity * 0.55))
                        }
                    } else if (note.accent && emotion === 'doom') {
                        add(track, midi - 6, position, length, Math.min(1, velocity * 0.6))
                    }
                }
                position += note.length
            })
            position += 4
        } while (repeat && position < SIXTEENTHS)

        // Contextual countermelody (Inclusive City MusicForm + MusicMemory):
        // answers the lead in its rests without stepping on word attacks or crowding its pitch
        if (!isDoom && form.counterLimit > 0) {
            const counterBase = track === 'them' ? tonic + 12 : tonic + 12
            const counterVelocity = Math.min(0.45, Math.max(0.18, level * 0.55 * form.density))
            let candidates = []
            if (mood.echoMotif && (mood.modulated || isPivot || form.recall)) {
                // thematic transformation : restate an earlier clause's motif (inverted if trouble struck)
                const invert = EMOTIONS[emotion].family === 'troubled' && mood.echoMotif.family === 'bright'
                candidates = restateMotif(mood.echoMotif.shape, mode, counterBase, chord, invert, counterVelocity)
            } else {
                for (let step = 0; step < SIXTEENTHS; ++step) {
                    if (plan.cells[step] && (step % 2 === 0 || emotion === 'celebrating' || emotion === 'frustrated')) {
                        const gene = plan.genes[(step + bar) % plan.genes.length]
                        const length = emotion === 'frustrated' || emotion === 'celebrating' ? 2 : 4
                        if (step + length <= SIXTEENTHS) {
                            candidates.push({
                                midi: degreeToMidi(mode, gene, counterBase),
                                at: step,
                                length,
                                velocity: counterVelocity
                            })
                        }
                    }
                }
            }
            const restrained = emotion === 'calm' || emotion === 'sad' || emotion === 'uncertain'
            const limit = Math.min(form.counterLimit, restrained ? 2 : 4)
            complementaryNotes(candidates, leadNotes, limit).forEach(note => {
                add(track, note.midi, note.at, note.length, note.velocity)
            })
        }
    }

    addOrchestra(events, { emotion, bar, form: form.role })
    // Make room for the orchestra and narration in the electronic rhythm bed.
    events.forEach(event => {
        if (event.track === 'pad') event.velocity *= isDoom ? 0.32 : 0.42
        if (event.track === 'arp') event.velocity *= form.role === 'contrast' ? 0.25 : 0.5
        if (event.track === 'bass') event.velocity *= intimate ? 0.42 : 0.78
        if (event.track === 'kick') event.velocity *= 0.74
        if (event.track === 'hat' || event.track === 'snare') event.velocity *= 0.55
    })
    return { events, mode, feel, emotion, form: form.role, key: mood.key || 0, bpm: tempoFor(mood), chord }
}

// The last word. A fair contract resolves, a bad one is left to rot
export const composeEnding = overall => {
    const valence = Math.max(-1, Math.min(1, overall.balance * 1.6))
    const mode = modeFor(valence)
    const events = []
    const add = (track, midi, at, length, velocity) => events.push({ track, midi, at, length, velocity })
    const finish = (emotion, endingMode, bpm) => {
        addOrchestra(events, { emotion, length: 32, ending: true })
        return { events, mode: endingMode, emotion, bpm, bars: 2 }
    }

    if (overall.balance < -0.2) {
        // the tritone, held, with the bell tolling three times and a sinking Dies Irae brass figure
        ;[0, 1, 4].forEach(interval => add('pad', degreeToMidi(MODES[0], interval, ROOT - 12), 0, 32, 0.6))
        add('bass', ROOT - 24, 0, 32, 1)
        ;[0, 10, 20].forEach((at, index) => {
            add('bell', ROOT - 12, at, 12, 1 - index * 0.25)
            add('bell', ROOT - 6, at, 12, 0.7 - index * 0.2)
            add('kick', 0, at, 1, 1)
        })
        ;[[1, 0, 10], [0, 10, 10], [-3, 20, 12]].forEach(([degree, at, length]) => {
            add('them', degreeToMidi(MODES[0], degree, ROOT), at, length, 0.65)
        })
        return finish('doom', MODES[0], 60)
    }

    if (overall.balance < 0.2) {
        // neither here nor there : a suspended chord that never lands
        ;[0, 3, 4].forEach(interval => add('pad', degreeToMidi(mode, interval), 0, 32, 0.4))
        add('bass', ROOT - 24, 0, 32, 0.6)
        add('you', degreeToMidi(mode, 1, ROOT + 24), 0, 8, 0.35)
        add('you', degreeToMidi(mode, 3, ROOT + 24), 8, 24, 0.4)
        return finish('uncertain', mode, 86)
    }

    // four, five, home. everybody happy. the five holds its fourth for a
    // moment before giving way, and home has a ninth on top
    const centre = ROOT + 9
    ;[[3, 0, [0, 2, 4, 6]], [4, 8, [0, 2, 4, 6]], [0, 16, [0, 2, 4, 8]]].forEach(([chord, at, colour]) => {
        const length = chord === 0 ? 16 : 8
        const tones = voice(colour.map(step => degreeToMidi(mode, chord + step)), centre)
        if (chord === 4) {
            const third = voice([degreeToMidi(mode, chord + 2)], centre)[0]
            tones.filter(midi => midi !== third).forEach(midi => add('pad', midi, at, length, 0.45))
            add('pad', voice([degreeToMidi(mode, chord + 3)], centre)[0], at, 4, 0.45)
            add('pad', third, at + 4, 4, 0.45)
        } else {
            tones.forEach(midi => add('pad', midi, at, length, 0.45))
        }
        add('bass', degreeToMidi(mode, chord, ROOT - 24), at, length, 0.8)
        add('kick', 0, at, 1, 0.8)
    })
    ;[0, 2, 4, 7].forEach((degree, index) => {
        add('you', degreeToMidi(mode, degree, ROOT + 24), 16 + index * 2, 8, 0.6)
        add('arp', degreeToMidi(mode, degree + 2, ROOT + 12), 16 + index * 2, 4, 0.35)
    })
    return finish('happy', mode, 100)
}

// the mood the listener actually hears : it drifts between phrases so that
// the music breathes, but drops straight into doom without a warning
export const blendMood = (previous, phrase) => {
    const sudden = phrase.doom || phrase.pivot || !previous
    const mix = sudden ? 1 : 0.65
    const blend = (from, to) => from + (to - from) * mix
    const valence = previous ? blend(previous.valence, phrase.valence) : phrase.valence
    const severity = previous ? blend(previous.severity, phrase.severity) : phrase.severity
    const blended = {
        valence,
        severity,
        doom: phrase.doom,
        pivot: phrase.pivot,
        beneficiary: phrase.beneficiary,
        uncertainty: phrase.uncertainty || 0
    }
    // The key only moves when the feeling changes family, or for the lift
    // into celebration. A song that has jumped here starts in the key of
    // the feeling it lands in
    const emotion = emotionFor(blended)
    // keyFamily remembers which family chose the key, as calm passes it on
    const { family, key: requested } = EMOTIONS[emotion]
    const held = previous ? previous.key || 0 : 0
    const heldFamily = previous && previous.keyFamily
    const moves = requested !== null && (heldFamily !== family || (emotion === 'celebrating' && previous.emotion !== emotion))
    const key = normaliseKey(moves ? requested : held)
    const keyFamily = moves ? family : heldFamily

    // Music memory (Inclusive City MusicMemory) : keep up to 8 motifs from
    // earlier clauses so a later turn of heart can recall and transform them
    const memory = previous && previous.memory ? [...previous.memory] : []
    const echoMotif = [...memory].reverse().find(entry => entry.family !== family) || memory[memory.length - 1] || null
    if (phrase.words && phrase.words.length >= 3) {
        const shape = motifShape(composeMelody({ ...phrase, emotion }))
        if (shape) {
            memory.push({ family, emotion, shape })
            if (memory.length > 8) {
                memory.shift()
            }
        }
    }

    return {
        ...blended,
        emotion,
        key,
        keyFamily,
        modulated: !!previous && key !== held,
         ...(memory.length ? { memory } : {}),
        ...(echoMotif ? { echoMotif } : {})
    }
}
