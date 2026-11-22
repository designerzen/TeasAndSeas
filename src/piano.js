// A small, locally synthesised piano sample bank. Damped, slightly inharmonic
// strings and a short hammer transient give each strike its own decaying body.
// No remote samples, model downloads or audio context are needed to make PCM.

export const PIANO_SAMPLE_RATE = 22050
export const PIANO_NOTES = [36, 43, 48, 55, 60, 67, 72, 79, 84]

export const pianoSamples = (midi, sampleRate = PIANO_SAMPLE_RATE) => {
    const hz = 440 * 2 ** ((midi - 69) / 12)
    const seconds = Math.max(2.5, 5.5 - (midi - 36) * 0.045)
    const samples = new Float32Array(Math.ceil(seconds * sampleRate))
    const inharmonicity = 0.00006 + (midi - 36) * 0.000002
    for (let harmonic = 1; harmonic <= 12; ++harmonic) {
        const frequency = hz * harmonic * Math.sqrt(1 + inharmonicity * harmonic * harmonic)
        if (frequency >= sampleRate * 0.45) break
        const amplitude = (harmonic === 1 ? 1 : 0.7 / harmonic ** 1.35)
        const decay = Math.exp(-(1.1 + harmonic * 0.5 + (midi - 36) * 0.024) / sampleRate)
        // A two-pole recurrence produces a damped sinusoid without a sine call
        // for every sample. Upper partials decay faster than the fundamental.
        const phase = 2 * Math.PI * frequency / sampleRate
        const coefficient = 2 * Math.cos(phase) * decay
        const damping = decay * decay
        let previous = 0
        let current = Math.sin(phase) * amplitude
        for (let i = 0; i < samples.length; ++i) {
            samples[i] += current
            const next = coefficient * current - damping * previous
            previous = current
            current = next
        }
    }
    let seed = midi * 7919
    let hammer = 0
    let peak = 0
    for (let i = 0; i < samples.length; ++i) {
        const t = i / sampleRate
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        hammer = hammer * 0.65 + (seed / 2147483648) * 0.35
        const attack = Math.min(1, t / 0.003)
        const fade = Math.min(1, (samples.length - 1 - i) / (sampleRate * 0.06))
        samples[i] = (samples[i] + hammer * 0.1 * Math.exp(-t * 110)) * attack * fade
        peak = Math.max(peak, Math.abs(samples[i]))
    }
    const gain = peak ? 0.8 / peak : 0
    for (let i = 0; i < samples.length; ++i) samples[i] *= gain
    return samples
}
