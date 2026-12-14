// The band.
// Plays whatever the composer writes for the current mood, a beat at a
// time, so that the music can change direction as soon as the contract does

import * as Tone from 'tone'
import { composeBar, composeEnding, keyName, tonicFor, SIXTEENTHS, FEEL_DOOM } from './composer'
import { TIMBRES, ORCHESTRA } from './timbres'
import { createBows } from './strings'
import { pianoSamples, PIANO_NOTES, PIANO_SAMPLE_RATE } from './piano'
import snareFile from './assets/snare.wav'
import kickFile from './assets/kick.wav'

const KICK = 'C1'
const SNARE = 'D1'
const NEUTRAL = { valence: 0, severity: 0, doom: false, pivot: false, beneficiary: 'neutral' }

// Emotion-driven sonic sculpting using lightweight filters and a single shared
// hall send so the audio thread stays well within budget even on dense bars.
const HALL_PROFILES = {
    celebrating: { eq: 9200, orchSend: 0.32, bandSend: 0.20, subGain: 0.22, voiceSend: 0.16 },
    happy:       { eq: 7600, orchSend: 0.26, bandSend: 0.16, subGain: 0.18, voiceSend: 0.14 },
    calm:        { eq: 4800, orchSend: 0.34, bandSend: 0.20, subGain: 0.20, voiceSend: 0.18 },
    uncertain:   { eq: 4200, orchSend: 0.38, bandSend: 0.24, subGain: 0.26, voiceSend: 0.22 },
    sad:         { eq: 3200, orchSend: 0.46, bandSend: 0.34, subGain: 0.46, voiceSend: 0.26 },
    frustrated:  { eq: 5400, orchSend: 0.16, bandSend: 0.12, subGain: 0.42, voiceSend: 0.08 },
    doom:        { eq: 3200, orchSend: 0.46, bandSend: 0.27, subGain: 0.60, voiceSend: 0.24 }
}

let ensemble = null
let contextReady = false
let loop

let mood = NEUTRAL
let melody = []
let melodyCursor = 0
let bar = 0
let phraseBar = 0
let beat = 0
let composed
let isNewPhrase = false
let heldChord = []
// whoever is at the microphone, and the sounds they are making right now
let vocal = null
let sounding = []
let busyUntil = 0
let listeners = {}

// callbacks that queue up the next phrase are given a head start,
// so that it is ready before the beat it needs to land on
const LEAD = 0.3

const note = midi => Tone.Frequency(midi, 'midi').toFrequency()

// Deterministic tiny micro-timing offset (seconds) so chords and accompaniment
// breathe like human players instead of a rigid sequencer
const humanise = (event, sixteenth) => {
    const jitter = (((event.midi * 17 + event.at * 31) % 11) - 5) / 5
    if (event.track === 'piano') {
        return Math.min(sixteenth * 0.16, ((event.midi % 12) * 0.0012) + jitter * 0.003)
    }
    if (event.track === 'strings' || event.track === 'choir') {
        return Math.max(0, jitter * 0.006)
    }
    return 0
}

// Tell the page about something at the moment it is heard. Unlike the beat
// pulse these must never be dropped when the page is busy, because the
// next phrase is waiting on them
const announce = (callback, time) => {
    callback && setTimeout(callback, Math.max(0, (time - Tone.now()) * 1000))
}

// Build the full orchestral + electronic + vocal signal chain on the active
// Tone context (either live or Tone.Offline for media export).
// Uses ONE shared convolution hall via lightweight send gains and bounded
// polyphony so Web Audio never overruns its render quantum.
export const buildEnsemble = () => {
    const limiter = new Tone.Limiter(-1.5).toDestination()
    const master = new Tone.Compressor({ threshold: -14, ratio: 3, attack: 0.02, release: 0.25 }).connect(limiter)

    // Single shared concert hall reverb fed by per-bus send gains
    const hall = new Tone.Reverb({ decay: 2.6, preDelay: 0.02, wet: 1 }).connect(master)
    const bandSend = new Tone.Gain(0.18).connect(hall)
    const orchSend = new Tone.Gain(0.28).connect(hall)
    const voiceSend = new Tone.Gain(0.15).connect(hall)

    // Electronic band bus : closes like a door as terms worsen
    const filter = new Tone.Filter(8000, 'lowpass')
    filter.connect(master)
    filter.connect(bandSend)
    const grit = new Tone.Distortion({ distortion: 0.5, wet: 0 }).connect(filter)
    const echo = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.28, wet: 0.18 }).connect(filter)

    // Orchestral bus : bypasses electronic distortion so bow detail & piano remain emotive
    const orchestralEQ = new Tone.Filter(5800, 'lowpass')
    orchestralEQ.connect(master)
    orchestralEQ.connect(orchSend)

    const stringSeat = new Tone.Panner(-0.28).connect(orchestralEQ)
    const celloSeat = new Tone.Panner(0.22).connect(orchestralEQ)
    const hornSeat = new Tone.Panner(0.14).connect(orchestralEQ)
    const pianoSeat = new Tone.Panner(-0.14).connect(orchestralEQ)
    const bows = createBows({
        strings: new Tone.Panner(-0.06).connect(orchestralEQ),
        violin: stringSeat, spiccato: stringSeat, cello: celloSeat
    })

    // Clean sub-octave bus for physical gravity without muddying the midrange
    const subGain = new Tone.Gain(0.2).connect(master)
    const subFilter = new Tone.Filter(140, 'lowpass').connect(subGain)

    const pianoBank = Object.fromEntries(PIANO_NOTES.map(midi => {
        const pcm = pianoSamples(midi)
        const buffer = Tone.getContext().createBuffer(1, pcm.length, PIANO_SAMPLE_RATE)
        buffer.copyToChannel(pcm, 0)
        return [midi, buffer]
    }))

    // THE VOICE : shares the room via the shared hall send without heavy pitch-shift DSP
    const voice = new Tone.Gain(1.4)
    const voiceHighpass = new Tone.Filter(95, 'highpass')
    const drive = new Tone.Distortion({ distortion: 0.35, wet: 0 })
    voice.connect(voiceHighpass)
    voiceHighpass.connect(drive)
    drive.connect(master)
    drive.connect(voiceSend)

    const effects = {
        limiter, master, hall,
        bandSend, orchSend, voiceSend,
        orchestralEQ, subGain, subFilter,
        filter, grit, echo,
        voice, voiceHighpass, drive
    }

    const instruments = {
        strings: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 8, options: ORCHESTRA.strings }).connect(stringSeat),
        spiccato: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 6, options: ORCHESTRA.spiccato }).connect(stringSeat),
        cello: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 4, options: ORCHESTRA.cello }).connect(celloSeat),
        horns: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 4, options: ORCHESTRA.horns }).connect(hornSeat),
        choir: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 4, options: ORCHESTRA.choir }).connect(orchestralEQ),
        sub: new Tone.Synth(ORCHESTRA.sub).connect(subFilter),
        piano: new Tone.Sampler({ urls: pianoBank, attack: 0, release: 0.65, volume: -9 }).connect(pianoSeat),
        timpani: new Tone.PolySynth({ voice: Tone.MembraneSynth, maxPolyphony: 3, options: ORCHESTRA.timpani }).connect(orchestralEQ),

        // the chords and the arpeggio change their sound with the emotion (see timbres.js)
        pad: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 8, options: { ...TIMBRES.calm.pad, volume: -20 } }).connect(grit),
        arp: new Tone.PolySynth({ voice: Tone.Synth, maxPolyphony: 6, options: { ...TIMBRES.calm.arp, volume: -22 } }).connect(echo),

        bass: new Tone.MonoSynth({
            oscillator: { type: 'sawtooth' },
            filter: { Q: 2, type: 'lowpass', rolloff: -24 },
            envelope: { attack: 0.01, decay: 0.2, sustain: 0.8, release: 0.3 },
            filterEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.5, baseFrequency: 80, octaves: 2.5 },
            volume: -15
        }).connect(grit),

        // your voice : a clear bell-like tone, high up
        you: new Tone.PolySynth({
            voice: Tone.FMSynth,
            maxPolyphony: 6,
            options: {
                harmonicity: 2,
                modulationIndex: 3,
                envelope: { attack: 0.005, decay: 0.3, sustain: 0.2, release: 0.55 },
                modulationEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.1, release: 0.3 },
                volume: -14
            }
        }).connect(echo),

        // their voice : brass, down low
        them: new Tone.PolySynth({
            voice: Tone.Synth,
            maxPolyphony: 6,
            options: {
                oscillator: { type: 'fatsquare', count: 2, spread: 12 },
                envelope: { attack: 0.04, decay: 0.2, sustain: 0.6, release: 0.3 },
                volume: -20
            }
        }).connect(grit),

        bell: new Tone.PolySynth({
            voice: Tone.FMSynth,
            maxPolyphony: 4,
            options: {
                harmonicity: 3.01,
                modulationIndex: 14,
                envelope: { attack: 0.001, decay: 3.6, sustain: 0, release: 3.2 },
                modulationEnvelope: { attack: 0.001, decay: 1.8, sustain: 0, release: 1.6 },
                volume: -12
            }
        }).connect(orchestralEQ),

        // a sampler rather than players so that each hit can have its own weight
        drums: new Tone.Sampler({ urls: { [KICK]: kickFile, [SNARE]: snareFile }, volume: -6 }).connect(filter),

        hat: new Tone.NoiseSynth({
            noise: { type: 'white' },
            envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
            volume: -22
        }).connect(new Tone.Filter(7000, 'highpass').connect(filter))
    }

    const ready = Promise.all([
        bows.ready,
        Tone.loaded(),
        hall.ready
    ]).catch(error => {
        console.warn('Some sounds failed to load', error)
    })

    return { instruments, effects, bows, dressed: null, ready }
}

// a change of heart changes the instruments. done at the top of a bar
// once the old chord has been let go of
export const dressEnsemble = (state, emotion) => {
    if (!state || emotion === state.dressed || !TIMBRES[emotion]) {
        return
    }
    state.dressed = emotion
    const timbre = TIMBRES[emotion]
    const { instruments } = state
    instruments.pad.set(timbre.pad)
    instruments.arp.set(timbre.arp)
    timbre.bass && instruments.bass.set(timbre.bass)
    timbre.you && instruments.you.set(timbre.you)
    timbre.them && instruments.them.set(timbre.them)
}

// the mix follows the mood too : electronic room, orchestral hall & sub gravity
export const colourEnsemble = (effects, current, seconds = 0.8, atTime) => {
    const { valence = 0, severity = 0, emotion = 'calm', doom = false } = current
    const darkness = Math.max(0, -valence)
    const profile = HALL_PROFILES[emotion] || HALL_PROFILES.calm

    const ramp = (param, value) => {
        if (!param) return
        if (seconds === 0 && atTime !== undefined) {
            param.setValueAtTime(value, atTime)
        } else {
            param.rampTo(value, seconds, atTime)
        }
    }

    ramp(effects.filter.frequency, 9000 - darkness * 6500 + Math.max(0, valence) * 3000)
    ramp(effects.echo.wet, emotion === 'frustrated' ? 0.08 : emotion === 'celebrating' ? 0.26 : 0.18)
    ramp(effects.grit.wet, doom ? 0.09 : severity * 0.06)
    ramp(effects.drive.wet, doom ? 0.12 : severity * 0.05)

    ramp(effects.orchestralEQ.frequency, profile.eq)
    ramp(effects.orchSend.gain, profile.orchSend)
    ramp(effects.bandSend.gain, profile.bandSend)
    ramp(effects.voiceSend.gain, profile.voiceSend)
    ramp(effects.subGain.gain, profile.subGain)
}

// play one composer event at a moment in time
export const playEvent = (state, event, at, sixteenth, { isHeld = true, held = null, singer = null, onVoiceLayer = null, onWord = null } = {}) => {
    const { instruments } = state
    const offset = Math.max(0, at + humanise(event, sixteenth))
    const length = Math.max(0.05, event.length * sixteenth * 0.92)
    const bowed = ['strings', 'violin', 'cello', 'spiccato'].includes(event.track)
    if (bowed && state.bows.play(event, offset, event.length * sixteenth)) return
    const instrument = instruments[event.track === 'violin' ? 'strings' : event.track]
    if (!instrument && event.track !== 'kick' && event.track !== 'snare') {
        return
    }
    const { drums } = instruments
    switch (event.track) {
        case 'pad':
            if (event.bowed) return
            // a suspension that resolves mid bar is not held
            if (isHeld && held && event.at === 0 && event.length === SIXTEENTHS) {
                held.push(note(event.midi))
                instrument.triggerAttack(note(event.midi), offset, event.velocity)
            } else {
                instrument.triggerAttackRelease(note(event.midi), length, offset, event.velocity)
            }
            break
        case 'kick':
        case 'snare':
            drums.loaded && drums.triggerAttack(event.track === 'kick' ? KICK : SNARE, at, event.velocity * (event.track === 'kick' ? 1 : 0.6))
            break
        case 'hat':
            instrument.triggerAttackRelease(0.05, at, event.velocity)
            break
        case 'bell':
            instrument.triggerAttackRelease(note(event.midi), 3.6, at, event.velocity)
            break
        default: {
            const sung = singer && singer.style === 'sung' && event.word !== undefined && singer.melody[event.word]
            if (sung) {
                // The singer takes the tune. Let the band fill any unsung words.
                sung.layers.forEach(layer => onVoiceLayer && onVoiceLayer(layer, at))
                onWord && onWord(event.word, at)
                if (sung.layers.length) return
            }
            instrument.triggerAttackRelease(note(event.midi), length, offset, event.velocity)
        }
    }
}

const toBuffer = (samples, sampleRate) => {
    const buffer = Tone.getContext().createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(samples, 0)
    return buffer
}

// The singer already renders a low harmony on trigger words. A half-speed
// copy here would spill over the next word and obscure its consonants.
const voiceSound = (buffer, at, rate = 1, level = 1) => {
    const source = new Tone.ToneBufferSource({ url: buffer, playbackRate: rate, fadeOut: 0.01 }).connect(ensemble.effects.voice)
    source.onended = () => {
        sounding = sounding.filter(other => other !== source)
        source.dispose()
    }
    sounding.push(source)
    source.start(at, 0, undefined, level)
    return source
}

// A natural voice says its whole phrase in one go, starting on the beat.
// Each word is played a touch faster or slower so that it lands in key
const startSpeaking = (speaker, time) => {
    const source = voiceSound(speaker.buffer, time, speaker.segments[0].rate)
    speaker.isStarted = true
    busyUntil = time + speaker.duration
    speaker.segments.forEach((segment, index) => {
        const at = time + segment.time
        // glide rather than jump, so that the joins cannot be heard
        index && source.playbackRate.setTargetAtTime(segment.rate, at, 0.015)
        announce(speaker.onWord && (() => speaker.onWord(index)), at)
    })
    announce(speaker.onStart, time)
    announce(speaker.onEnd, time + speaker.duration - LEAD)
}

// play the composer events that fall inside one beat of the bar
const perform = (events, from, time, sixteenth) => {
    const singer = vocal
    const safeBase = Math.max(Tone.immediate() + 0.005, time)
    events.forEach(event => {
        if (event.at >= from && event.at < from + 4) {
            playEvent(ensemble, event, safeBase + (event.at - from) * sixteenth, sixteenth, {
                isHeld: true,
                held: heldChord,
                singer,
                onVoiceLayer: (layer, at) => voiceSound(layer.buffer, at, layer.rate, layer.level),
                onWord: (index, at) => announce(singer && singer.onWord && (() => singer.onWord(index)), at)
            })
        }
    })
}

const releaseChord = time => {
    heldChord.length && ensemble.instruments.pad.triggerRelease(heldChord, time)
    heldChord = []
}

const isSinging = () => !!vocal && vocal.style === 'sung'

// a voice singing the words only gets to sing them once
const compose = () => composeBar({ bar, phraseBar, mood, melody, melodyCursor, repeat: !isSinging() })

// Called on every beat. The music is only ever written one bar ahead and
// played one beat ahead, so a new phrase is never more than a beat away
const onBeat = time => {
    const transport = Tone.getTransport()

    // if the page froze for a while the clock tries to catch up by playing
    // every beat it missed at once. nobody wants to hear that
    if (time < Tone.now() - 0.35) {
        return
    }

    const isFresh = isNewPhrase
    if (isNewPhrase) {
        isNewPhrase = false
        const fresh = compose()
        // a real change of scene starts a new bar there and then.
        // anything less keeps the groove and just swaps the tune
        if (!composed || fresh.emotion !== composed.emotion || fresh.feel !== composed.feel || fresh.mode !== composed.mode || fresh.key !== composed.key || mood.doom || mood.pivot) {
            if (beat > 0) {
                beat = 0
                bar++
            }
        } else if (beat > 0) {
            // the new tune starts on this beat rather than at the top of the bar
            melodyCursor = -beat * 4
            composed = compose()
        }
    }

    if (beat === 0) {
        const previousBpm = composed ? composed.bpm : 0
        composed = compose()
        releaseChord(time)
        ensemble.bows.release(time, 0.24)
        dressEnsemble(ensemble, composed.emotion)
        if (!previousBpm || mood.doom || mood.pivot) {
            transport.bpm.setValueAtTime(composed.bpm, time)
        } else if (composed.bpm !== previousBpm) {
            transport.bpm.rampTo(composed.bpm, 0.35, time)
        }
        colourEnsemble(ensemble.effects, mood, 0.8, time)
        const info = { bar, bpm: composed.bpm, mode: composed.mode.name, key: keyName(mood), feel: composed.feel, emotion: composed.emotion }
        Tone.getDraw().schedule(() => listeners.onBar && listeners.onBar(info), time)
    }

    const sixteenth = 60 / composed.bpm / 4
    const current = beat
    const isHeavy = composed.feel === FEEL_DOOM

    if (isFresh && isSinging()) {
        announce(vocal.onStart, time)
    }
    // a speaker waits for a beat that comes after the last one has finished talking
    if (vocal && vocal.style === 'spoken' && !vocal.isStarted && time >= busyUntil - 0.03) {
        startSpeaking(vocal, time)
    }

    perform(composed.events, current * 4, time, sixteenth)
    Tone.getDraw().schedule(() => listeners.onBeat && listeners.onBeat(current, isHeavy), time)

    // has the singer reached the end of the tune?
    if (isSinging() && !vocal.isEnding) {
        const sungSoFar = melodyCursor + current * 4
        if (sungSoFar + 4 >= vocal.length) {
            const singer = vocal
            singer.isEnding = true
            const end = time + (singer.length - sungSoFar) * sixteenth
            announce(singer.onEnd, end - LEAD)
        }
    }

    if (++beat === 4) {
        beat = 0
        bar++
        phraseBar++
        melodyCursor += SIXTEENTHS
    }
}

// must be called from a click as browsers do not allow uninvited noise
export const startAudio = async (callbacks = {}) => {
    if (!contextReady) {
        contextReady = true
        // Playback latency hint + generous lookAhead prevent buffer underruns
        Tone.setContext(new Tone.Context({ latencyHint: 'playback', lookAhead: 0.18 }))
    }
    await Tone.start()
    listeners = callbacks
    if (!ensemble) {
        ensemble = buildEnsemble()
        await ensemble.ready
    }
    const transport = Tone.getTransport()
    transport.stop()
    transport.cancel()
    transport.position = 0
    silence()
    bar = 0
    beat = 0
    phraseBar = 0
    melodyCursor = 0
    mood = NEUTRAL
    melody = []
    composed = undefined
    isNewPhrase = false
    hush()
    loop = transport.scheduleRepeat(onBeat, '4n')
    transport.start('+0.1')
}

// a new phrase has begun : the next beat will follow it
export const setMood = (nextMood, nextMelody = []) => {
    vocal = null
    mood = nextMood
    melody = nextMelody
    melodyCursor = 0
    phraseBar = 0
    isNewPhrase = true
    ensemble && colourEnsemble(ensemble.effects, mood, 0.4)
}

// A new phrase sung by a voice : one sound per word, on the notes of the
// melody (see singer.js). The band plays the answering phrases
export const sing = (nextMood, performance, callbacks = {}) => {
    const notes = performance.melody.map(sung => ({
        ...sung,
        layers: sung.layers.map(layer => ({ ...layer, buffer: toBuffer(layer.samples, layer.sampleRate) }))
    }))
    setMood(nextMood, notes)
    vocal = {
        style: 'sung',
        melody: notes,
        length: notes.reduce((sum, sung) => sum + sung.length, 0),
        ...callbacks
    }
}

// A new phrase spoken by a natural voice, retuned word by word.
// The band plays the melody on its own as usual
export const speak = (nextMood, nextMelody, performance, callbacks = {}) => {
    setMood(nextMood, nextMelody)
    vocal = {
        style: 'spoken',
        buffer: toBuffer(performance.samples, performance.sampleRate),
        segments: performance.segments,
        duration: performance.duration,
        ...callbacks
    }
}

// stop the voice mid-word and forget what it was going to say
export const hush = () => {
    vocal = null
    busyUntil = 0
    sounding.slice().forEach(source => source.stop())
}

// something dreadful was just said out loud
export const toll = () => {
    if (!ensemble) {
        return
    }
    const now = Tone.now() + 0.01
    const { instruments } = ensemble
    const root = tonicFor(mood) - 12
    instruments.bell.triggerAttackRelease([note(root), note(root + 6)], 3.6, now, 0.9)
    instruments.drums.loaded && instruments.drums.triggerAttack(KICK, now, 1)
    instruments.timpani.triggerAttackRelease(note(root), 1, now, 0.8)
}

const silence = () => {
    if (!ensemble) {
        return
    }
    heldChord = []
    const { instruments } = ensemble
    ensemble.bows.release(Tone.immediate(), 0.06)
    ;['pad', 'arp', 'you', 'them', 'bell', 'strings', 'spiccato', 'cello', 'horns', 'choir', 'piano', 'timpani']
        .forEach(name => instruments[name].releaseAll())
    instruments.sub.triggerRelease()
    instruments.bass.triggerRelease()
}

export const pauseAudio = () => {
    if (!ensemble) {
        return
    }
    Tone.getTransport().pause()
    hush()
    silence()
    // pick the bar up from the top so that the chord comes back
    beat = 0
}

export const resumeAudio = () => {
    ensemble && Tone.getTransport().start()
}

export const stopAudio = () => {
    if (!ensemble) {
        return
    }
    const transport = Tone.getTransport()
    transport.stop()
    transport.cancel()
    loop = undefined
    hush()
    silence()
}

// stop the band and play the closing chords. resolves when they have rung out
export const playEnding = overall => new Promise(resolve => {
    if (!ensemble) {
        return resolve()
    }
    const transport = Tone.getTransport()
    loop !== undefined && transport.clear(loop)
    loop = undefined
    vocal = null
    silence()

    const ending = composeEnding(overall)
    const sixteenth = 60 / ending.bpm / 4
    const isBad = overall.balance < -0.2
    dressEnsemble(ensemble, ending.emotion)
    const start = Tone.now() + 0.1
    colourEnsemble(ensemble.effects, {
        valence: Math.max(-1, Math.min(1, overall.balance * 1.6)),
        severity: isBad ? 0.8 : 0,
        doom: isBad,
        emotion: ending.emotion
    }, 0.25)
    ending.events.forEach(event => playEvent(ensemble, event, start + event.at * sixteenth, sixteenth, { isHeld: false }))
    const seconds = ending.bars * SIXTEENTHS * sixteenth
    setTimeout(resolve, (seconds + 3.6) * 1000)
})

// 0 to 1 from the volume slider
export const setVolume = volume => {
    const output = Tone.getDestination()
    output.mute = volume <= 0
    if (volume > 0) {
        output.volume.rampTo(Tone.gainToDb(volume * volume), 0.05)
    }
}
