// The colours of the band.
// Each emotion dresses the chords, arpeggio, bass and lead voices in a
// different sound, so that a change of heart is heard in the instruments
// as well as the notes. Adapted from Inclusive City's timbres.ts & fmSynth.ts.
// Partials are harmonic amplitudes starting at the fundamental. These are
// synthesised sketches, not imitations of real instruments
//
// programs are the general midi instruments written to the MIDI file

// Dedicated orchestral desks keep their identity across emotions; the score
// changes their register, articulation, dynamics and density instead.
export const ORCHESTRA = {
    strings: {
        oscillator: { type: 'fatcustom', partials: [1, 0.62, 0.38, 0.22, 0.13, 0.07, 0.035], count: 4, spread: 11 },
        envelope: { attack: 0.72, decay: 0.45, sustain: 0.82, release: 1.35 },
        volume: -16
    },
    spiccato: {
        oscillator: { type: 'custom', partials: [1, 0.58, 0.36, 0.18, 0.09] },
        envelope: { attack: 0.012, decay: 0.15, sustain: 0.06, release: 0.11 },
        volume: -19
    },
    cello: {
        oscillator: { type: 'fatcustom', partials: [1, 0.72, 0.44, 0.26, 0.14, 0.07], count: 3, spread: 7 },
        envelope: { attack: 0.22, decay: 0.4, sustain: 0.78, release: 0.95 },
        volume: -15
    },
    horns: {
        oscillator: { type: 'fatcustom', partials: [1, 0.8, 0.48, 0.22, 0.09, 0.03], count: 2, spread: 6 },
        envelope: { attack: 0.24, decay: 0.35, sustain: 0.68, release: 0.9 },
        volume: -18
    },
    choir: {
        oscillator: { type: 'fatcustom', partials: [1, 0.32, 0.42, 0.14, 0.08, 0.03], count: 3, spread: 16 },
        envelope: { attack: 1.1, decay: 0.6, sustain: 0.72, release: 1.8 },
        volume: -21
    },
    sub: {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.55, decay: 0.4, sustain: 0.9, release: 1.6 },
        volume: -11
    },
    timpani: {
        pitchDecay: 0.03,
        octaves: 0.5,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 1.1, sustain: 0, release: 0.85 },
        volume: -13
    }
}

export const TIMBRES = {
    // wide, bright strings, a sparkling pluck, punchy bass and radiant chime
    celebrating: {
        pad: {
            oscillator: { type: 'fatsawtooth', count: 3, spread: 32 },
            envelope: { attack: 0.25, decay: 0.4, sustain: 0.8, release: 1.6 }
        },
        arp: {
            oscillator: { type: 'custom', partials: [1, 0.5, 0.33, 0.25, 0.12, 0.08] },
            envelope: { attack: 0.002, decay: 0.18, sustain: 0.05, release: 0.3 }
        },
        bass: {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.005, decay: 0.18, sustain: 0.75, release: 0.25 },
            filterEnvelope: { attack: 0.005, decay: 0.18, sustain: 0.45, release: 0.4, baseFrequency: 110, octaves: 3 }
        },
        you: {
            harmonicity: 2,
            modulationIndex: 4,
            envelope: { attack: 0.003, decay: 0.35, sustain: 0.25, release: 0.8 },
            modulationEnvelope: { attack: 0.005, decay: 0.25, sustain: 0.15, release: 0.4 }
        },
        them: {
            oscillator: { type: 'fatsawtooth', count: 2, spread: 16 },
            envelope: { attack: 0.03, decay: 0.2, sustain: 0.6, release: 0.3 }
        },
        programs: { pad: 48, arp: 46 }
    },
    // warm and rounded, nylon pluck and electric keys
    happy: {
        pad: {
            oscillator: { type: 'fattriangle', count: 3, spread: 20 },
            envelope: { attack: 0.2, decay: 0.4, sustain: 0.75, release: 1.4 }
        },
        arp: {
            oscillator: { type: 'custom', partials: [1, 0.5, 0.16, 0.25, 0.07, 0.1] },
            envelope: { attack: 0.003, decay: 0.14, sustain: 0.06, release: 0.25 }
        },
        bass: {
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.008, decay: 0.16, sustain: 0.7, release: 0.25 },
            filterEnvelope: { attack: 0.008, decay: 0.15, sustain: 0.35, release: 0.35, baseFrequency: 95, octaves: 2.2 }
        },
        you: {
            harmonicity: 1,
            modulationIndex: 2.5,
            envelope: { attack: 0.004, decay: 0.28, sustain: 0.2, release: 0.55 },
            modulationEnvelope: { attack: 0.003, decay: 0.24, sustain: 0.08, release: 0.2 }
        },
        them: {
            oscillator: { type: 'fatsquare', count: 2, spread: 10 },
            envelope: { attack: 0.04, decay: 0.2, sustain: 0.55, release: 0.3 }
        },
        programs: { pad: 89, arp: 24 }
    },
    // soft air that breathes in and out, glass and flute-like lead
    calm: {
        pad: {
            oscillator: { type: 'fatcustom', partials: [1, 0.08, 0.22, 0.04, 0.1, 0.025, 0.04], count: 3, spread: 18 },
            envelope: { attack: 0.8, decay: 0.5, sustain: 0.7, release: 2.4 }
        },
        arp: {
            oscillator: { type: 'custom', partials: [1, 0, 0.1, 0, 0.04] },
            envelope: { attack: 0.004, decay: 0.6, sustain: 0.02, release: 1.2 }
        },
        bass: {
            oscillator: { type: 'sine' },
            envelope: { attack: 0.03, decay: 0.25, sustain: 0.75, release: 0.5 },
            filterEnvelope: { attack: 0.02, decay: 0.25, sustain: 0.3, release: 0.5, baseFrequency: 70, octaves: 1.5 }
        },
        you: {
            harmonicity: 1,
            modulationIndex: 1.2,
            envelope: { attack: 0.04, decay: 0.3, sustain: 0.35, release: 0.7 },
            modulationEnvelope: { attack: 0.03, decay: 0.2, sustain: 0.15, release: 0.3 }
        },
        them: {
            oscillator: { type: 'fattriangle', count: 2, spread: 8 },
            envelope: { attack: 0.05, decay: 0.25, sustain: 0.5, release: 0.4 }
        },
        programs: { pad: 91, arp: 98 }
    },
    // a reedy organ that holds its breath and a hollow woody lead
    uncertain: {
        pad: {
            oscillator: { type: 'custom', partials: [1, 0.7, 0.45, 0.6, 0.08, 0.2, 0.03, 0.15] },
            envelope: { attack: 0.06, decay: 0.1, sustain: 0.85, release: 0.6 }
        },
        arp: {
            oscillator: { type: 'custom', partials: [1, 0.12, 0.65, 0.08, 0.32, 0.05, 0.15] },
            envelope: { attack: 0.02, decay: 0.12, sustain: 0.3, release: 0.2 }
        },
        bass: {
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.025, decay: 0.2, sustain: 0.6, release: 0.35 },
            filterEnvelope: { attack: 0.02, decay: 0.2, sustain: 0.3, release: 0.4, baseFrequency: 75, octaves: 1.8 }
        },
        you: {
            harmonicity: 1.5,
            modulationIndex: 2.2,
            envelope: { attack: 0.025, decay: 0.25, sustain: 0.3, release: 0.5 },
            modulationEnvelope: { attack: 0.02, decay: 0.18, sustain: 0.2, release: 0.3 }
        },
        them: {
            oscillator: { type: 'fatsquare', count: 2, spread: 18 },
            envelope: { attack: 0.04, decay: 0.2, sustain: 0.55, release: 0.35 }
        },
        programs: { pad: 19, arp: 71 }
    },
    // slow bowed strings, a muted pluck and a weeping lyrical voice
    sad: {
        pad: {
            oscillator: { type: 'fatcustom', partials: [1, 0.65, 0.45, 0.3, 0.2, 0.14, 0.1, 0.07], count: 3, spread: 12 },
            envelope: { attack: 0.6, decay: 0.5, sustain: 0.7, release: 2 }
        },
        arp: {
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.005, decay: 0.3, sustain: 0.05, release: 0.5 }
        },
        bass: {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.06, decay: 0.3, sustain: 0.85, release: 0.7 },
            filterEnvelope: { attack: 0.06, decay: 0.3, sustain: 0.35, release: 0.6, baseFrequency: 65, octaves: 1.6 }
        },
        you: {
            harmonicity: 1,
            modulationIndex: 1.8,
            envelope: { attack: 0.05, decay: 0.4, sustain: 0.35, release: 0.9 },
            modulationEnvelope: { attack: 0.05, decay: 0.3, sustain: 0.15, release: 0.5 }
        },
        them: {
            oscillator: { type: 'fatsawtooth', count: 2, spread: 10 },
            envelope: { attack: 0.07, decay: 0.3, sustain: 0.65, release: 0.7 }
        },
        programs: { pad: 49, arp: 46 }
    },
    // nasal and buzzing, with a clav that nags and a biting acid bass
    frustrated: {
        pad: {
            oscillator: { type: 'fatsquare', count: 2, spread: 24 },
            envelope: { attack: 0.04, decay: 0.3, sustain: 0.6, release: 0.5 }
        },
        arp: {
            oscillator: { type: 'custom', partials: [1, 0.8, 0.2, 0.45, 0.1, 0.25] },
            envelope: { attack: 0.001, decay: 0.05, sustain: 0.03, release: 0.05 }
        },
        bass: {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.003, decay: 0.12, sustain: 0.5, release: 0.12 },
            filterEnvelope: { attack: 0.003, decay: 0.12, sustain: 0.25, release: 0.15, baseFrequency: 95, octaves: 3.2 }
        },
        you: {
            harmonicity: 3,
            modulationIndex: 3.5,
            envelope: { attack: 0.003, decay: 0.15, sustain: 0.2, release: 0.25 },
            modulationEnvelope: { attack: 0.002, decay: 0.1, sustain: 0.2, release: 0.15 }
        },
        them: {
            oscillator: { type: 'fatsawtooth', count: 3, spread: 24 },
            envelope: { attack: 0.015, decay: 0.15, sustain: 0.65, release: 0.2 }
        },
        programs: { pad: 81, arp: 7 }
    },
    // a vast, slow, out of tune choir of saws and monolithic low brass
    doom: {
        pad: {
            oscillator: { type: 'fatsawtooth', count: 4, spread: 45 },
            envelope: { attack: 1, decay: 0.5, sustain: 0.9, release: 3 }
        },
        arp: {
            oscillator: { type: 'sine' },
            envelope: { attack: 0.01, decay: 0.4, sustain: 0, release: 0.4 }
        },
        bass: {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.04, decay: 0.4, sustain: 0.95, release: 1 },
            filterEnvelope: { attack: 0.04, decay: 0.4, sustain: 0.35, release: 0.8, baseFrequency: 55, octaves: 2 }
        },
        you: {
            harmonicity: 2.76,
            modulationIndex: 5,
            envelope: { attack: 0.01, decay: 0.5, sustain: 0.15, release: 1.2 },
            modulationEnvelope: { attack: 0.01, decay: 0.4, sustain: 0.1, release: 0.8 }
        },
        them: {
            oscillator: { type: 'fatsawtooth', count: 4, spread: 34 },
            envelope: { attack: 0.08, decay: 0.3, sustain: 0.75, release: 0.9 }
        },
        programs: { pad: 95, arp: 88 }
    }
}
