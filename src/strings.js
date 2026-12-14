// One mono bank of VSCO 2 CE section recordings. Each sustained bow has a
// 420 ms crossfade back to 0.75 s baked into its last frames. Short strokes
// are one-shots. All offsets are seconds, independent of output sample rate.
import * as Tone from 'tone'
import bankUrl from './assets/strings.flac?url'

const sections = {
    cello:    { offset: 0,    roots: [36, 40, 43, 47, 50, 53, 57] },
    strings:  { offset: 17.5, roots: [48, 52, 55, 59, 62, 66, 69, 72, 76, 79, 83] },
    tremolo:  { offset: 45,   roots: [55, 59, 62, 65, 69, 72] },
    spiccato: { offset: 60,   roots: [55, 59, 62, 66] }
}

export const bowSample = ({ track, midi, tremolo }) => {
    const short = track === 'spiccato'
    const section = sections[tremolo ? 'tremolo' : track === 'violin' ? 'strings' : track]
    const { roots, offset } = section
    const root = roots.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b)
    const size = short ? 0.5 : 2.5
    const start = offset + roots.indexOf(root) * size
    return { start, end: start + size, rate: 2 ** ((midi - root) / 12), short }
}

// Share the decoded PCM between live playback and successive exports.
let loadedBank
export const createBows = seats => {
    const context = Tone.getContext()
    const active = new Set()
    let bank
    loadedBank ??= Tone.ToneAudioBuffer.load(bankUrl)
    const ready = loadedBank.then(buffer => { bank = buffer }).catch(error => {
        loadedBank = null
        console.warn('Using synthesised strings', error)
    })

    const play = (event, at, duration) => {
        if (!bank) return false
        const { start, end, rate, short } = bowSample(event)
        const source = context.createBufferSource()
        const level = new Tone.Gain({ context, gain: 0 }).connect(seats[event.track])
        Tone.connect(source, level)
        source.buffer = bank
        source.playbackRate.value = rate
        source.loop = !short
        if (!short) {
            source.loopStart = start + 0.75
            source.loopEnd = end
        }

        // The bow gathers pressure, then eases before the next player enters.
        // A tremolo peaks late. A falling answer leans on its first note.
        const peak = event.velocity * (short ? 0.56 : event.tremolo ? 0.42 : 0.64)
        const attack = short ? 0.004 : Math.min(0.16, duration * 0.2)
        const release = event.diminish ? 1.2 : short ? 0.09 : Math.min(0.38, duration * 0.32)
        const stop = at + Math.min(duration + release, short ? 0.49 / rate : Infinity)
        const gain = level.gain
        gain.setValueAtTime(0, at)
        gain.linearRampToValueAtTime(peak * (short ? 1 : 0.6), at + attack)
        if (!short) {
            gain.linearRampToValueAtTime(peak, at + duration * (event.tremolo ? 0.8 : 0.48))
            gain.linearRampToValueAtTime(peak * (event.diminish ? 0.42 : 0.7), at + duration)
        }
        gain.linearRampToValueAtTime(0, stop)
        const bow = { source, gain, stop }
        if (!context.isOffline) active.add(bow)
        source.onended = () => {
            active.delete(bow)
            source.disconnect()
            level.dispose()
        }
        source.start(at, start)
        source.stop(stop)
        return true
    }

    // A pivot can interrupt a long bow mid-bar. Fade through the change,
    // including any strokes already queued by the look-ahead scheduler.
    const release = (at, tail) => {
        for (const bow of active) {
            if (bow.stop <= at + tail) continue
            bow.gain.cancelAndHoldAtTime(at)
            bow.gain.linearRampToValueAtTime(0, at + tail)
            bow.source.stop(at + tail)
            bow.stop = at + tail
        }
    }
    return { ready, play, release }
}
