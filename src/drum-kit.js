import * as Tone from 'tone'
import bankUrl from './assets/percussion.flac?url'
import bank from './assets/percussion.json'

// One-shots have their own recorded decays. The bass drum stays central,
// with the hand drums spread between two players either side of the snare.
const levels = {
    kick: 0.66, granCassa: 0.8, frame: 0.59, conga: 0.47, slap: 0.42,
    snare: 0.43, rim: 0.46, tom: 0.54, floorTom: 0.63, wood: 0.38,
    clave: 0.35, shaker: 0.45, tambourine: 0.27, cymbal: 0.29,
    triangle: 0.1, gong: 0.33, timpani: 0.6
}
const timpaniRoots = [41.5, 46.9, 52.4]

export const strokeFor = ({ track, midi, velocity, take = 0 }) => {
    const { start, duration, takes } = bank[track]
    let index = take % takes.length
    let rate = 1 + ((take * 7) % 5 - 2) * 0.006
    if (track === 'timpani') {
        const root = timpaniRoots.reduce((a, b) => Math.abs(a - midi) < Math.abs(b - midi) ? a : b)
        index = timpaniRoots.indexOf(root)
        rate = 2 ** ((midi - root) / 12)
    } else if (track === 'snare') {
        index = take % 2 + (velocity >= 0.54 ? 2 : 0)
    } else if (track === 'tambourine') {
        index = take % 2 + (velocity < 0.42 ? 2 : 0)
    }
    return { offset: start + index * duration, duration, rate, gain: levels[track] * velocity }
}

let loadedBank
export const createDrumKit = output => {
    const context = Tone.getContext()
    const active = new Set()
    const left = new Tone.Panner(-0.3).connect(output)
    const right = new Tone.Panner(0.32).connect(output)
    const seats = { shaker: left, conga: left, tom: left, triangle: left,
        tambourine: right, wood: right, slap: right, cymbal: right, floorTom: right }
    let buffer
    loadedBank ??= Tone.ToneAudioBuffer.load(bankUrl)
    const ready = loadedBank.then(decoded => { buffer = decoded }).catch(error => {
        loadedBank = null
        console.warn('Using the basic drum kit', error)
    })

    const play = (event, time) => {
        if (!buffer || !Object.hasOwn(bank, event.track)) return false
        const { offset, duration, rate, gain } = strokeFor(event)
        const source = context.createBufferSource()
        const level = context.createGain()
        source.buffer = buffer
        source.playbackRate.value = rate
        level.gain.value = gain
        source.connect(level)
        Tone.connect(level, seats[event.track] || output)
        const hit = { source, level }
        if (!context.isOffline) active.add(hit)
        source.onended = () => {
            active.delete(hit)
            source.disconnect()
            level.disconnect()
        }
        // Duration here is measured in the original recording, before tuning.
        source.start(time, offset, duration)
        return true
    }
    const silence = time => {
        for (const { source, level } of active) {
            level.gain.setTargetAtTime(0, time, 0.008)
            source.stop(time + 0.05)
        }
        active.clear()
    }
    return { play, ready, silence }
}
