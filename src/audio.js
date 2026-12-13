// The band.
// Plays whatever the composer writes for the current mood, a beat at a
// time, so that the music can change direction as soon as the contract does

import * as Tone from 'tone'
import { composeBar, composeEnding, keyName, SIXTEENTHS, FEEL_DOOM } from './composer'
import { TIMBRES, ORCHESTRA } from './timbres'
import { pianoSamples, PIANO_NOTES, PIANO_SAMPLE_RATE } from './piano'
import snareFile from './assets/snare.wav'
import kickFile from './assets/kick.wav'

const KICK = 'C1'
const SNARE = 'D1'
const NEUTRAL = { valence: 0, severity: 0, doom: false, pivot: false, beneficiary: 'neutral' }

// Emotion-driven sonic sculpting for the orchestra, hall, and sub gravity
const HALL_PROFILES = {
    celebrating: { eq: 9600, hallWet: 0.34, vibrato: 0.08, chorusWet: 0.32, subGain: 0.22, voiceWet: 0.16 },
    happy:       { eq: 7800, hallWet: 0.28, vibrato: 0.07, chorusWet: 0.26, subGain: 0.18, voiceWet: 0.14 },
    calm:        { eq: 4800, hallWet: 0.34, vibrato: 0.09, chorusWet: 0.28, subGain: 0.20, voiceWet: 0.18 },
    uncertain:   { eq: 4200, hallWet: 0.40, vibrato: 0.12, chorusWet: 0.36, subGain: 0.26, voiceWet: 0.22 },
    sad:         { eq: 3200, hallWet: 0.48, vibrato: 0.15, chorusWet: 0.42, subGain: 0.46, voiceWet: 0.28 },
    frustrated:  { eq: 5400, hallWet: 0.18, vibrato: 0.03, chorusWet: 0.12, subGain: 0.42, voiceWet: 0.09 },
    doom:        { eq: 2400, hallWet: 0.54, vibrato: 0.13, chorusWet: 0.38, subGain: 0.95, voiceWet: 0.34 }
}

let ensemble = null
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
        // gentle hand roll across pitches + subtle touch variance
        return Math.min(sixteenth * 0.18, ((event.midi % 12) * 0.0014) + jitter * 0.004)
    }
    if (event.track === 'strings' || event.track === 'choir') {
        return Math.max(0, jitter * 0.008)
    }
    if (event.track === 'arp' || event.track === 'spiccato') {
        return jitter * 0.004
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
// Tone context (either live or Tone.Offline for media export)
export const buildEnsemble = ({ offline = false } = {}) => {
    const limiter = new Tone.Limiter(-1.5).toDestination()
    const master = new Tone.Compressor({ threshold: -14, ratio: 3, attack: 0.02, release: 0.25 }).connect(limiter)

    // Live audio analysers for audio-reactive visuals
    const waveAnalyser = offline ? null : new Tone.Analyser('waveform', 128)
    const fftAnalyser = offline ? null : new Tone.Analyser('fft', 64)
    if (!offline) {
        master.connect(waveAnalyser)
        master.connect(fftAnalyser)
    }

    const reverb = new Tone.Reverb({ decay: 5.2, wet: 0.18 }).connect(master)
    // closes as things get worse, like a door
    const filter = new Tone.Filter(8000, 'lowpass').connect(reverb)
    const grit = new Tone.Distortion({ distortion: 0.55, wet: 0 }).connect(filter)
    const echo = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.32, wet: 0.22 }).connect(filter)

    // The orchestra shares a warm concert hall and bypasses electronic distortion,
    // so bow detail, vibrato shimmer and piano attacks remain emotive even in doom.
    const hall = new Tone.Reverb({ decay: 4.4, preDelay: 0.03, wet: 0.28 }).connect(master)
    const orchestralEQ = new Tone.Filter(5800, 'lowpass').connect(hall)

    // Living string shimmer: gentle chorus + subtle vibrato so strings & cello breathe
    const stringChorus = new Tone.Chorus({ frequency: 1.6, delayTime: 2.5, depth: 0.35, wet: 0.28 }).connect(orchestralEQ)
    stringChorus.start(0)
    const stringVibrato = new Tone.Vibrato({ frequency: 4.6, depth: 0.08 }).connect(stringChorus)

    const stringSeat = new Tone.Panner(-0.30).connect(stringVibrato)
    const celloSeat = new Tone.Panner(0.24).connect(stringVibrato)
    const choirSeat = new Tone.Panner(0).connect(stringChorus)
    const hornSeat = new Tone.Panner(0.16).connect(orchestralEQ)
    const pianoSeat = new Tone.Panner(-0.14).connect(orchestralEQ)
    const spiccatoSeat = new Tone.Panner(-0.20).connect(orchestralEQ)

    // Clean sub-octave bus for physical gravity without muddying the midrange
    const subGain = new Tone.Gain(0.2).connect(master)
    const subFilter = new Tone.Filter(140, 'lowpass').connect(subGain)

    const pianoBank = Object.fromEntries(PIANO_NOTES.map(midi => {
        const pcm = pianoSamples(midi)
        const buffer = Tone.getContext().createBuffer(1, pcm.length, PIANO_SAMPLE_RATE)
        buffer.copyToChannel(pcm, 0)
        return [midi, buffer]
    }))

    // THE VOICE : shares the emotional space with the band while staying intelligible
    const voice = new Tone.Gain(1.4)
    const voiceHighpass = new Tone.Filter(95, 'highpass')
    const voiceReverb = new Tone.Reverb({ decay: 2.6, wet: 0.16 }).connect(master)
    const drive = new Tone.Distortion({ distortion: 0.38, wet: 0 }).connect(voiceReverb)
    // doom brings a second voice an octave below
    const demon = new Tone.Gain(0).connect(drive)
    voice.connect(voiceHighpass)
    voiceHighpass.connect(drive)
    if (!offline) {
        voiceHighpass.connect(new Tone.PitchShift({ pitch: -12, windowSize: 0.08 }).connect(demon))
    }

    const effects = {
        limiter, master, waveAnalyser, fftAnalyser,
        reverb, hall, orchestralEQ, stringChorus, stringVibrato,
        subGain, subFilter, filter, grit, echo,
        voice, voiceHighpass, voiceReverb, drive, demon
    }

    const instruments = {
        strings: new Tone.PolySynth(Tone.Synth, ORCHESTRA.strings).connect(stringSeat),
        spiccato: new Tone.PolySynth(Tone.Synth, ORCHESTRA.spiccato).connect(spiccatoSeat),
        cello: new Tone.PolySynth(Tone.Synth, ORCHESTRA.cello).connect(celloSeat),
        horns: new Tone.PolySynth(Tone.Synth, ORCHESTRA.horns).connect(hornSeat),
        choir: new Tone.PolySynth(Tone.Synth, ORCHESTRA.choir).connect(choirSeat),
        sub: new Tone.PolySynth(Tone.Synth, ORCHESTRA.sub).connect(subFilter),
        piano: new Tone.Sampler({ urls: pianoBank, attack: 0, release: 0.72, volume: -12 }).connect(pianoSeat),
        timpani: new Tone.PolySynth(Tone.MembraneSynth, ORCHESTRA.timpani).connect(hall),
        // the chords and the arpeggio change their sound with the emotion (see timbres.js)
        pad: new Tone.PolySynth(Tone.Synth, { ...TIMBRES.calm.pad, volume: -20 }).connect(grit),

        arp: new Tone.PolySynth(Tone.Synth, { ...TIMBRES.calm.arp, volume: -22 }).connect(echo),

        bass: new Tone.MonoSynth({
            oscillator: { type: 'sawtooth' },
            filter: { Q: 2, type: 'lowpass', rolloff: -24 },
            envelope: { attack: 0.01, decay: 0.2, sustain: 0.8, release: 0.3 },
            filterEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.5, baseFrequency: 80, octaves: 2.5 },
            volume: -10
        }).connect(grit),

        // your voice : a clear bell-like tone, high up
        you: new Tone.PolySynth(Tone.FMSynth, {
            harmonicity: 2,
            modulationIndex: 3,
            envelope: { attack: 0.005, decay: 0.3, sustain: 0.2, release: 0.6 },
            modulationEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.1, release: 0.3 },
            volume: -14
        }).connect(echo),

        // their voice : brass, down low
        them: new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'fatsquare', count: 2, spread: 12 },
            envelope: { attack: 0.04, decay: 0.2, sustain: 0.6, release: 0.3 },
            volume: -16
        }).connect(grit),

        bell: new Tone.PolySynth(Tone.FMSynth, {
            harmonicity: 3.01,
            modulationIndex: 14,
            envelope: { attack: 0.001, decay: 4.5, sustain: 0, release: 4.5 },
            modulationEnvelope: { attack: 0.001, decay: 2.2, sustain: 0, release: 2.2 },
            volume: -7
        }).connect(hall),

        // a sampler rather than players so that each hit can have its own weight
        drums: new Tone.Sampler({ urls: { [KICK]: kickFile, [SNARE]: snareFile }, volume: -6 }).connect(filter),

        hat: new Tone.NoiseSynth({
            noise: { type: 'white' },
            envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
            volume: -22
        }).connect(new Tone.Filter(7000, 'highpass').connect(filter))
    }

    const ready = Promise.all([
        Tone.loaded(),
        reverb.ready,
        hall.ready,
        voiceReverb.ready
    ]).catch(error => {
        console.warn('Some sounds failed to load', error)
    })

    return { instruments, effects, dressed: null, ready }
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

// the mix follows the mood too : electronic room, orchestral hall, vibrato & sub gravity
export const colourEnsemble = (effects, current, seconds = 1, atTime) => {
    const { valence = 0, severity = 0, emotion = 'calm', doom = false } = current
    const darkness = Math.max(0, -valence)
    const profile = HALL_PROFILES[emotion] || HALL_PROFILES.calm

    const ramp = (param, value) => {
        if (!param) return
        if (atTime !== undefined) {
            param.setValueAtTime(value, atTime)
        } else {
            param.rampTo(value, seconds)
        }
    }

    ramp(effects.filter.frequency, 9000 - darkness * 6500 + Math.max(0, valence) * 3000)
    ramp(effects.reverb.wet, emotion === 'sad' ? 0.42 : 0.16 + severity * 0.4)
    ramp(effects.echo.wet, emotion === 'frustrated' ? 0.08 : emotion === 'celebrating' ? 0.30 : 0.20)
    ramp(effects.grit.wet, doom ? 0.58 : severity * 0.28)
    ramp(effects.drive.wet, doom ? 0.35 : severity * 0.12)
    ramp(effects.demon.gain, doom ? 0.8 : 0)

    ramp(effects.orchestralEQ.frequency, profile.eq)
    ramp(effects.hall.wet, profile.hallWet)
    ramp(effects.stringChorus.wet, profile.chorusWet)
    ramp(effects.stringVibrato.depth, profile.vibrato)
    ramp(effects.subGain.gain, profile.subGain)
    ramp(effects.voiceReverb.wet, profile.voiceWet)
}

// play one composer event at a moment in time
export const playEvent = (state, event, at, sixteenth, { isHeld = true, held = null, singer = null, onVoiceLayer = null, onWord = null } = {}) => {
    const { instruments } = state
    const offset = Math.max(0, at + humanise(event, sixteenth))
    const length = Math.max(0.05, event.length * sixteenth * 0.95)
    const instrument = instruments[event.track]
    if (!instrument && event.track !== 'kick' && event.track !== 'snare') {
        return
    }
    const { drums } = instruments
    switch (event.track) {
        case 'pad':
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
            instrument.triggerAttackRelease(note(event.midi), 4.5, at, event.velocity)
            break
        default: {
            const sung = singer && singer.style === 'sung' && event.word !== undefined && singer.melody[event.word]
            if (sung) {
                // the voice sings this note, so the instrument steps back and doubles it
                sung.layers.forEach(layer => onVoiceLayer && onVoiceLayer(layer, at))
                onWord && onWord(event.word, at)
            }
            instrument.triggerAttackRelease(note(event.midi), length, offset, event.velocity * (sung ? 0.45 : 1))
        }
    }
}

const toBuffer = (samples, sampleRate) => {
    const buffer = Tone.getContext().createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(samples, 0)
    return buffer
}

// one sound from the voice, sent through its effects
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
    events.forEach(event => {
        if (event.at >= from && event.at < from + 4) {
            playEvent(ensemble, event, time + (event.at - from) * sixteenth, sixteenth, {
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
    if (time < Tone.now() - 0.3) {
        return
    }

    const isFresh = isNewPhrase
    if (isNewPhrase) {
        isNewPhrase = false
        const fresh = compose()
        // a real change of scene starts a new bar there and then.
        // anything less keeps the groove and just swaps the tune
        if (!composed || fresh.feel !== composed.feel || fresh.mode !== composed.mode || fresh.key !== composed.key || mood.doom || mood.pivot) {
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
        dressEnsemble(ensemble, composed.emotion)
        if (!previousBpm || mood.doom || mood.pivot) {
            transport.bpm.setValueAtTime(composed.bpm, time)
        } else if (composed.bpm !== previousBpm) {
            transport.bpm.rampTo(composed.bpm, 0.35, time)
        }
        colourEnsemble(ensemble.effects, mood)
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

// Real-time audio energy (0..1) for reactive visuals
export const getAudioEnergy = () => {
    if (!ensemble || !ensemble.effects.waveAnalyser || !ensemble.effects.fftAnalyser) {
        return { level: 0, bass: 0, mid: 0, high: 0 }
    }
    const wave = ensemble.effects.waveAnalyser.getValue()
    let sum = 0
    for (let i = 0; i < wave.length; ++i) {
        sum += wave[i] * wave[i]
    }
    const level = Math.min(1, Math.sqrt(sum / wave.length) * 3.2)

    const fft = ensemble.effects.fftAnalyser.getValue()
    const band = (from, to) => {
        let total = 0
        let count = 0
        for (let i = from; i < Math.min(to, fft.length); ++i) {
            total += Math.max(0, (fft[i] + 90) / 70)
            count++
        }
        return count ? Math.min(1, total / count) : 0
    }
    return {
        level,
        bass: band(0, 6),
        mid: band(6, 22),
        high: band(22, 48)
    }
}

// must be called from a click as browsers do not allow uninvited noise
export const startAudio = async (callbacks = {}) => {
    await Tone.start()
    listeners = callbacks
    if (!ensemble) {
        ensemble = buildEnsemble({ offline: false })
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
// melody (see singer.js). The band doubles the tune underneath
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
    const now = Tone.now()
    const { instruments } = ensemble
    instruments.bell.triggerAttackRelease([note(38), note(44)], 4.5, now, 0.92)
    instruments.drums.loaded && instruments.drums.triggerAttack(KICK, now, 1)
    instruments.timpani.triggerAttackRelease(note(38), 1.2, now, 0.85)
}

const silence = () => {
    if (!ensemble) {
        return
    }
    heldChord = []
    const { instruments } = ensemble
    ;['pad', 'arp', 'you', 'them', 'bell', 'strings', 'spiccato', 'cello', 'horns', 'choir', 'sub', 'piano', 'timpani']
        .forEach(name => instruments[name].releaseAll())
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
