// Offline audio & video export powered by Mediabunny and Tone.Offline.
// Renders the exact same orchestral score, vocal buffers and atmospheric
// karaoke stage into downloadable MP4/WebM video and WAV audio files.

import * as Tone from 'tone'
import {
    Output,
    Mp4OutputFormat,
    WebMOutputFormat,
    WavOutputFormat,
    BufferTarget,
    CanvasSource,
    AudioBufferSource,
    QUALITY_HIGH,
    getFirstEncodableVideoCodec,
    getFirstEncodableAudioCodec
} from 'mediabunny'
import { composeBar, composeMelody, composeEnding, blendMood, tonicFor, SIXTEENTHS, FEEL_DOOM } from './composer'
import { buildEnsemble, dressEnsemble, colourEnsemble, playEvent } from './audio'
import { barsFor } from './midi'
import { estimateWordSeconds } from './text'
import { drawVideoFrame } from './stage-renderer'
import { clamp } from './utils'

const TITLE_SECONDS = 1.6
const VERDICT_SECONDS = 3.2
const TOLL_GAP_SECONDS = 1.5

const slugify = name => (name || 'contract')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'contract'

// Build a deterministic timestamped timeline for the entire contract.
// Pure function so it can be unit-tested without Web Audio or WebCodecs.
export const buildExportTimeline = (analysis, {
    title = 'Contract',
    rate = 1,
    includeTitleCard = true,
    includeVerdictCard = true,
    voicePerformances = null
} = {}) => {
    const bars = []
    const phrases = []
    const beats = []
    const impacts = []

    const titleEnd = includeTitleCard ? TITLE_SECONDS : 0
    let cursor = titleEnd
    let mood = null
    let barIndex = 0
    let lastToll = -Infinity

    analysis.phrases.forEach((phrase, phraseIndex) => {
        mood = blendMood(mood, phrase)
        const perf = voicePerformances && voicePerformances[phraseIndex]
        const melody = perf && perf.style === 'sung' ? perf.melody : composeMelody(phrase)
        const first = composeBar({ bar: barIndex, mood, melody, repeat: !(perf && perf.style === 'sung') })
        const sixteenth = 60 / first.bpm / 4
        const barDuration = SIXTEENTHS * sixteenth

        let quantity
        if (perf && perf.style === 'sung') {
            const totalSixteenths = melody.reduce((sum, n) => sum + n.length, 0)
            quantity = Math.max(1, Math.ceil(totalSixteenths / SIXTEENTHS))
        } else if (perf && perf.style === 'spoken') {
            quantity = Math.max(1, Math.ceil(perf.duration / barDuration))
        } else {
            quantity = barsFor(phrase, first.bpm)
        }

        const phraseStart = cursor
        for (let phraseBar = 0; phraseBar < quantity; ++phraseBar) {
            const composed = composeBar({
                bar: barIndex,
                phraseBar,
                mood,
                melody,
                melodyCursor: phraseBar * SIXTEENTHS,
                repeat: !(perf && perf.style === 'sung')
            })
            const stepSixteenth = 60 / composed.bpm / 4
            const duration = SIXTEENTHS * stepSixteenth
            const heavy = composed.feel === FEEL_DOOM

            bars.push({
                index: barIndex,
                phraseIndex,
                phraseBar,
                start: cursor,
                duration,
                sixteenth: stepSixteenth,
                mood,
                composed
            })

            for (let b = 0; b < 4; ++b) {
                beats.push({ time: cursor + b * 4 * stepSixteenth, beat: b, heavy })
            }

            cursor += duration
            barIndex++
        }

        const phraseEnd = cursor
        const phraseDuration = phraseEnd - phraseStart

        // Word timestamps within the phrase
        let words
        if (perf && perf.style === 'sung') {
            let stepPos = 0
            words = phrase.words.map((word, index) => {
                const len = (melody[index] && melody[index].length) || 2
                const start = phraseStart + stepPos * sixteenth
                stepPos += len
                const end = Math.min(phraseEnd, phraseStart + stepPos * sixteenth)
                return { index, start, end, trigger: !!word.trigger }
            })
        } else if (perf && perf.style === 'spoken' && perf.segments) {
            words = phrase.words.map((word, index) => {
                const seg = perf.segments[index]
                const nextSeg = perf.segments[index + 1]
                const start = phraseStart + (seg ? seg.time : 0)
                const end = phraseStart + (nextSeg ? nextSeg.time : perf.duration)
                return { index, start, end, trigger: !!word.trigger }
            })
        } else {
            const weights = phrase.words.map(word => estimateWordSeconds(word.text, rate))
            const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1
            let wordCursor = phraseStart
            words = phrase.words.map((word, index) => {
                const share = (weights[index] / totalWeight) * phraseDuration
                const start = wordCursor
                wordCursor += share
                return { index, start, end: wordCursor, trigger: !!word.trigger }
            })
        }

        words.forEach(w => {
            if (w.trigger && w.start - lastToll >= TOLL_GAP_SECONDS) {
                lastToll = w.start
                impacts.push({ time: w.start, root: tonicFor(mood) - 12 })
            }
        })

        phrases.push({
            index: phraseIndex,
            phrase,
            mood,
            start: phraseStart,
            end: phraseEnd,
            words
        })
    })

    // Closing cadence
    const endingComposed = composeEnding(analysis.overall)
    const endingSixteenth = 60 / endingComposed.bpm / 4
    const endingDuration = endingComposed.bars * SIXTEENTHS * endingSixteenth
    const isBad = analysis.overall.balance < -0.2
    const endingMood = {
        valence: clamp(analysis.overall.balance * 1.6, -1, 1),
        severity: isBad ? 0.8 : 0,
        doom: analysis.overall.balance < -0.5,
        emotion: endingComposed.emotion
    }
    const endingStart = cursor
    const ending = {
        start: endingStart,
        duration: endingDuration,
        sixteenth: endingSixteenth,
        composed: endingComposed,
        mood: endingMood
    }

    const tailSeconds = includeVerdictCard ? Math.max(VERDICT_SECONDS, endingDuration + 1.8) : endingDuration + 1.8
    const totalDuration = endingStart + tailSeconds

    return {
        title,
        titleEnd,
        bars,
        phrases,
        beats,
        impacts,
        ending,
        verdict: {
            start: endingStart + 0.4,
            end: totalDuration,
            overall: analysis.overall,
            mood: endingMood
        },
        totalDuration
    }
}

// Compute per-frame audio energy { level, bass, mid, high } from a rendered AudioBuffer
export const computeEnergyTimeline = (audioBuffer, fps) => {
    const sampleRate = audioBuffer.sampleRate
    const totalFrames = Math.max(1, Math.ceil(audioBuffer.duration * fps))
    const left = audioBuffer.getChannelData(0)
    const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left
    const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps))

    const frames = []
    let smoothLevel = 0
    let smoothBass = 0
    let smoothMid = 0
    let smoothHigh = 0

    for (let f = 0; f < totalFrames; ++f) {
        const start = Math.min(left.length - 1, f * samplesPerFrame)
        const end = Math.min(left.length, start + samplesPerFrame)
        let sumSq = 0
        let lowSq = 0
        let highSq = 0
        let lp = 0
        let prev = 0
        const count = Math.max(1, end - start)

        for (let i = start; i < end; i += 2) {
            const sample = (left[i] + right[i]) * 0.5
            sumSq += sample * sample
            // Simple one-pole lowpass (~220 Hz) for bass energy
            lp += 0.04 * (sample - lp)
            lowSq += lp * lp
            // First-difference proxy for high-frequency shimmer
            const diff = sample - prev
            highSq += diff * diff
            prev = sample
        }

        const n = Math.max(1, Math.ceil(count / 2))
        const rawLevel = clamp(Math.sqrt(sumSq / n) * 2.8, 0, 1)
        const rawBass = clamp(Math.sqrt(lowSq / n) * 4.2, 0, 1)
        const rawHigh = clamp(Math.sqrt(highSq / n) * 2.4, 0, 1)
        const rawMid = clamp(rawLevel * 0.85 + rawHigh * 0.25, 0, 1)

        smoothLevel = smoothLevel * 0.55 + rawLevel * 0.45
        smoothBass = smoothBass * 0.6 + rawBass * 0.4
        smoothMid = smoothMid * 0.55 + rawMid * 0.45
        smoothHigh = smoothHigh * 0.5 + rawHigh * 0.5

        frames.push({ level: smoothLevel, bass: smoothBass, mid: smoothMid, high: smoothHigh })
    }
    return frames
}

// Render the full soundtrack offline using the exact same Tone.js orchestral & band engine
export const renderOfflineAudio = async (timeline, { voicePerformances = null, sampleRate = 44100 } = {}) => {
    const toneBuffer = await Tone.Offline(async context => {
        const state = buildEnsemble({ offline: true })
        await state.ready

        const createMonoBuffer = (samples, rate) => {
            const buffer = Tone.getContext().createBuffer(1, samples.length, rate)
            buffer.copyToChannel(samples, 0)
            return buffer
        }

        // Tone's instrument setters are immediate. Change them on the offline
        // clock, before the first attack of each bar. Otherwise every phrase
        // inherits the closing cadence's timbre, including its release times.
        const scheduleBar = entry => {
            const dress = () => dressEnsemble(state, entry.composed.emotion)
            if (entry.start === 0) dress()
            else context.setTimeout(dress, entry.start)
            colourEnsemble(state.effects, entry.mood, 0, entry.start)
            const singer = voicePerformances?.[entry.phraseIndex]

            entry.composed.events.forEach(event => {
                const at = entry.start + event.at * entry.sixteenth
                // MonoSynth bakes its envelope into the attack immediately.
                if (event.track === 'bass' && at > 0) {
                    context.setTimeout(() => playEvent(state, event, at, entry.sixteenth), at)
                    return
                }
                playEvent(state, event, at, entry.sixteenth, {
                    isHeld: false,
                    singer,
                    onVoiceLayer: (layer, when) => {
                        const buf = createMonoBuffer(layer.samples, layer.sampleRate)
                        const src = new Tone.ToneBufferSource({
                            url: buf,
                            playbackRate: layer.rate,
                            fadeOut: 0.01
                        }).connect(state.effects.voice)
                        src.start(when, 0, undefined, layer.level)
                    }
                })
            })
        }
        timeline.bars.forEach(scheduleBar)

        // Schedule spoken voice buffers (Kokoro / Piper) once per phrase
        if (voicePerformances) {
            timeline.phrases.forEach(entry => {
                const perf = voicePerformances[entry.index]
                if (perf && perf.style === 'spoken' && perf.samples) {
                    const buf = createMonoBuffer(perf.samples, perf.sampleRate)
                    const src = new Tone.ToneBufferSource({
                        url: buf,
                        playbackRate: perf.segments[0] ? perf.segments[0].rate : 1,
                        fadeOut: 0.01
                    }).connect(state.effects.voice)
                    src.start(entry.start, 0, undefined, 1)
                    perf.segments.forEach((seg, idx) => {
                        if (idx > 0) {
                            src.playbackRate.setTargetAtTime(seg.rate, entry.start + seg.time, 0.015)
                        }
                    })
                }
            })
        }

        // Schedule trigger-word bells & timpani impacts
        timeline.impacts.forEach(impact => {
            const bellHz1 = Tone.Frequency(impact.root, 'midi').toFrequency()
            const bellHz2 = Tone.Frequency(impact.root + 6, 'midi').toFrequency()
            state.instruments.bell.triggerAttackRelease([bellHz1, bellHz2], 4.5, impact.time, 0.9)
            state.instruments.timpani.triggerAttackRelease(bellHz1, 1.2, impact.time, 0.85)
        })

        // Schedule closing cadence
        scheduleBar(timeline.ending)
    }, timeline.totalDuration, 2, sampleRate)

    return toneBuffer.get()
}

// Encode an AudioBuffer to a lossless WAV file using Mediabunny
export const encodeAudioBuffer = async (audioBuffer, { title = 'Teas & Seas' } = {}) => {
    const output = new Output({
        format: new WavOutputFormat(),
        target: new BufferTarget()
    })
    const audioSource = new AudioBufferSource({ codec: 'pcm-s16' })
    output.addAudioTrack(audioSource)
    output.setMetadataTags({ title, artist: 'Teas & Seas' })

    await output.start()
    await audioSource.add(audioBuffer)
    audioSource.close()
    await output.finalize()

    return {
        buffer: output.target.buffer,
        mimeType: 'audio/wav',
        extension: 'wav'
    }
}

// Pick the best WebCodecs-supported container + video/audio codecs via Mediabunny
const chooseVideoFormat = async (width, height, audioBuffer) => {
    const candidates = [
        { create: () => new Mp4OutputFormat({ fastStart: 'in-memory' }), extension: 'mp4', mimeType: 'video/mp4' },
        { create: () => new WebMOutputFormat(), extension: 'webm', mimeType: 'video/webm' }
    ]
    for (const candidate of candidates) {
        const format = candidate.create()
        const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height })
        const audioCodec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate
        })
        if (videoCodec && audioCodec) {
            return { format, videoCodec, audioCodec, extension: candidate.extension, mimeType: candidate.mimeType }
        }
    }
    throw new Error('Video export requires WebCodecs support in this browser. Try Export Audio (WAV) or Download as MIDI instead.')
}

// Encode the full music video (canvas + audio) using Mediabunny
export const encodeVideoWithMediabunny = async (timeline, audioBuffer, {
    width = 1280,
    height = 720,
    fps = 30,
    onProgress = () => {},
    signal = null
} = {}) => {
    const { format, videoCodec, audioCodec, extension, mimeType } = await chooseVideoFormat(width, height, audioBuffer)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    const output = new Output({
        format,
        target: new BufferTarget()
    })
    const videoSource = new CanvasSource(canvas, {
        codec: videoCodec,
        quality: QUALITY_HIGH
    })
    const audioSource = new AudioBufferSource({
        codec: audioCodec,
        quality: QUALITY_HIGH
    })

    output.addVideoTrack(videoSource, { frameRate: fps })
    output.addAudioTrack(audioSource)
    output.setMetadataTags({ title: timeline.title, artist: 'Teas & Seas' })

    await output.start()
    await audioSource.add(audioBuffer)
    audioSource.close()

    const energies = computeEnergyTimeline(audioBuffer, fps)
    const totalFrames = Math.max(1, Math.ceil(timeline.totalDuration * fps))
    const frameDuration = 1 / fps

    let phraseCursor = 0
    let beatCursor = 0
    let impactCursor = 0
    let beatPulse = 0
    let shockwave = 0
    const smoothMood = { valence: 0, severity: 0, doom: false, emotion: 'calm' }

    for (let f = 0; f < totalFrames; ++f) {
        if (signal && signal.aborted) {
            await output.cancel()
            throw new DOMException('Export cancelled', 'AbortError')
        }

        const time = f * frameDuration

        // Trigger beat pulses & shockwaves at exact timestamps
        while (beatCursor < timeline.beats.length && timeline.beats[beatCursor].time <= time) {
            const b = timeline.beats[beatCursor++]
            beatPulse = b.beat === 0 ? (b.heavy ? 1 : 0.72) : 0.36
        }
        while (impactCursor < timeline.impacts.length && timeline.impacts[impactCursor].time <= time) {
            impactCursor++
            shockwave = 1
        }

        let scene = 'phrase'
        let activePhrase = null
        let wordIndex = -1
        let targetMood = { valence: 0, severity: 0, doom: false, emotion: 'calm' }

        if (time < timeline.titleEnd) {
            scene = 'title'
            targetMood = timeline.phrases[0] ? timeline.phrases[0].mood : targetMood
        } else if (time >= timeline.verdict.start) {
            scene = 'verdict'
            targetMood = timeline.verdict.mood
        } else {
            while (phraseCursor + 1 < timeline.phrases.length && timeline.phrases[phraseCursor].end <= time) {
                phraseCursor++
            }
            const entry = timeline.phrases[phraseCursor]
            if (entry) {
                activePhrase = entry.phrase
                targetMood = entry.mood
                for (let w = 0; w < entry.words.length; ++w) {
                    if (time >= entry.words[w].start) {
                        wordIndex = w
                    } else {
                        break
                    }
                }
            }
        }

        smoothMood.valence += ((targetMood.valence || 0) - smoothMood.valence) * 0.14
        smoothMood.severity += ((targetMood.severity || 0) - smoothMood.severity) * 0.14
        smoothMood.doom = !!targetMood.doom
        smoothMood.emotion = targetMood.emotion || (targetMood.doom ? 'doom' : 'calm')

        drawVideoFrame(ctx, width, height, {
            scene,
            title: timeline.title,
            phrase: activePhrase,
            wordIndex,
            overall: timeline.verdict.overall,
            time,
            mood: smoothMood,
            energy: energies[Math.min(f, energies.length - 1)] || { level: 0, bass: 0, mid: 0, high: 0 },
            beatPulse,
            shockwave
        })

        beatPulse *= 0.86
        shockwave *= 0.90

        await videoSource.add(time, frameDuration)

        if (f % 6 === 0 || f === totalFrames - 1) {
            onProgress((f + 1) / totalFrames)
        }
    }

    videoSource.close()
    await output.finalize()

    return {
        buffer: output.target.buffer,
        mimeType,
        extension
    }
}

const triggerDownload = (buffer, mimeType, filename) => {
    const blob = new Blob([buffer], { type: mimeType })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1500)
}

// High-level audio export flow
export const exportAudio = async (analysis, {
    title = 'contract',
    rate = 1,
    voicePerformances = null,
    onStatus = () => {}
} = {}) => {
    onStatus('Rendering soundtrack…', 15)
    const timeline = buildExportTimeline(analysis, {
        title,
        rate,
        includeTitleCard: false,
        includeVerdictCard: false,
        voicePerformances
    })
    const audioBuffer = await renderOfflineAudio(timeline, { voicePerformances })
    onStatus('Encoding audio with Mediabunny…', 82)
    const encoded = await encodeAudioBuffer(audioBuffer, { title })
    onStatus('Downloading audio…', 100)
    triggerDownload(encoded.buffer, encoded.mimeType, `${slugify(title)}.${encoded.extension}`)
    return encoded
}

// High-level video export flow
export const exportVideo = async (analysis, {
    title = 'contract',
    rate = 1,
    voicePerformances = null,
    width = 1280,
    height = 720,
    fps = 30,
    onStatus = () => {},
    signal = null
} = {}) => {
    onStatus('Rendering soundtrack…', 8)
    const timeline = buildExportTimeline(analysis, {
        title,
        rate,
        includeTitleCard: true,
        includeVerdictCard: true,
        voicePerformances
    })
    const audioBuffer = await renderOfflineAudio(timeline, { voicePerformances })
    if (signal && signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError')
    }
    onStatus('Encoding music video with Mediabunny…', 20)
    const encoded = await encodeVideoWithMediabunny(timeline, audioBuffer, {
        width,
        height,
        fps,
        signal,
        onProgress: p => onStatus(`Encoding music video (${Math.round(p * 100)}%)…`, Math.round(20 + p * 78))
    })
    onStatus('Downloading video…', 100)
    triggerDownload(encoded.buffer, encoded.mimeType, `${slugify(title)}.${encoded.extension}`)
    return encoded
}
