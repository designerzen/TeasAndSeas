// Atmospheric audio-reactive stage renderer.
// Drives both the live full-viewport backdrop behind the karaoke words
// and the frame-by-frame canvas renderer for Mediabunny video export.

import { mixColours, toCSS, clamp } from './utils'

export const PALETTE = {
    background: {
        calm: [12, 16, 24],
        good: [8, 56, 54],
        celebrating: [22, 64, 52],
        sad: [18, 16, 36],
        uncertain: [24, 22, 32],
        bad: [54, 6, 16],
        doom: [6, 0, 3]
    },
    ink: {
        calm: [226, 232, 244],
        good: [255, 248, 224],
        bad: [255, 224, 224],
        doom: [255, 238, 238]
    },
    accent: {
        calm: [138, 164, 206],
        good: [255, 209, 102],
        celebrating: [255, 224, 128],
        sad: [122, 138, 214],
        uncertain: [184, 158, 214],
        bad: [255, 78, 88],
        doom: [255, 20, 48]
    }
}

export const shadeColour = (tones, mood) => {
    const valence = clamp(mood.valence || 0, -1, 1)
    let base = valence >= 0
        ? mixColours(tones.calm, tones.good, valence)
        : mixColours(tones.calm, tones.bad, -valence)
    if (mood.emotion === 'sad' && tones.sad) {
        base = mixColours(base, tones.sad, 0.55)
    } else if (mood.emotion === 'uncertain' && tones.uncertain) {
        base = mixColours(base, tones.uncertain, 0.45)
    } else if (mood.emotion === 'celebrating' && tones.celebrating) {
        base = mixColours(base, tones.celebrating, 0.5)
    }
    return mood.doom ? mixColours(base, tones.doom, 0.72) : base
}

export const paletteFor = mood => ({
    background: shadeColour(PALETTE.background, mood),
    ink: shadeColour(PALETTE.ink, mood),
    accent: shadeColour(PALETTE.accent, mood)
})

// Deterministic particle seed so live and exported video look cohesive
const PARTICLE_COUNT = 36
const PARTICLES = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const a = ((i * 73 + 19) % 97) / 97
    const b = ((i * 41 + 7) % 89) / 89
    const c = ((i * 29 + 13) % 83) / 83
    return { x: a, y: b, speed: 0.12 + c * 0.32, size: 1 + (i % 4) * 0.9, phase: a * Math.PI * 2 }
})

// Draw the atmospheric, emotion-driven, audio-reactive backdrop
export const drawAtmosphere = (ctx, width, height, state) => {
    const {
        time = 0,
        mood = { valence: 0, severity: 0, doom: false, emotion: 'calm' },
        energy = { level: 0, bass: 0, mid: 0, high: 0 },
        beatPulse = 0,
        shockwave = 0,
        reducedMotion = false
    } = state

    const colors = paletteFor(mood)
    const emotion = mood.emotion || (mood.doom ? 'doom' : 'calm')
    const severity = clamp(mood.severity || 0, 0, 1)
    const cx = width * 0.5
    const cy = height * 0.5
    const minDim = Math.min(width, height)

    // 1. Base room fill
    ctx.fillStyle = toCSS(colors.background)
    ctx.fillRect(0, 0, width, height)

    // 2. Breathing radial glow driven by bass & beat
    const driftX = reducedMotion ? 0 : Math.sin(time * 0.35) * width * 0.06
    const driftY = reducedMotion ? 0 : Math.cos(time * 0.27) * height * 0.05
    const glowRadius = minDim * (0.58 + energy.bass * 0.24 + beatPulse * 0.14)
    const glowAlpha = clamp(0.14 + severity * 0.16 + energy.level * 0.22 + beatPulse * 0.12, 0.08, 0.55)

    const radial = ctx.createRadialGradient(cx + driftX, cy + driftY, 0, cx + driftX, cy + driftY, glowRadius)
    radial.addColorStop(0, toCSS(colors.accent, glowAlpha))
    radial.addColorStop(0.55, toCSS(colors.accent, glowAlpha * 0.28))
    radial.addColorStop(1, toCSS(colors.background, 0))
    ctx.fillStyle = radial
    ctx.fillRect(0, 0, width, height)

    if (!reducedMotion) {
        ctx.save()

        // 3. Emotion-specific kinetic atmosphere
        if (emotion === 'celebrating' || emotion === 'happy') {
            // Luminous aurora ribbons + rising warm embers
            const ribbons = emotion === 'celebrating' ? 3 : 2
            for (let r = 0; r < ribbons; ++r) {
                ctx.beginPath()
                const baseY = height * (0.36 + r * 0.15)
                const amp = minDim * (0.045 + energy.mid * 0.06 + r * 0.015)
                for (let x = 0; x <= width; x += Math.max(16, width / 40)) {
                    const norm = x / width
                    const y = baseY
                        + Math.sin(norm * Math.PI * 2.5 + time * (0.7 + r * 0.25) + r) * amp
                        + Math.cos(norm * Math.PI * 4 - time * 0.5) * amp * 0.35
                    if (x === 0) ctx.moveTo(x, y)
                    else ctx.lineTo(x, y)
                }
                ctx.strokeStyle = toCSS(colors.accent, 0.12 + energy.high * 0.16)
                ctx.lineWidth = Math.max(1.5, minDim * 0.004)
                ctx.stroke()
            }
            // Rising embers
            const count = emotion === 'celebrating' ? PARTICLE_COUNT : 20
            for (let i = 0; i < count; ++i) {
                const p = PARTICLES[i]
                const px = ((p.x + Math.sin(time * 0.4 + p.phase) * 0.03) % 1 + 1) % 1 * width
                const py = ((p.y - time * p.speed * 0.18) % 1 + 1) % 1 * height
                const radius = p.size * (1 + energy.high * 1.4)
                ctx.fillStyle = toCSS(colors.accent, 0.18 + Math.sin(time * 2 + p.phase) * 0.12 + energy.high * 0.18)
                ctx.beginPath()
                ctx.arc(px, py, radius, 0, Math.PI * 2)
                ctx.fill()
            }
        } else if (emotion === 'sad') {
            // Descending silver-indigo rain veil
            ctx.lineCap = 'round'
            for (let i = 0; i < PARTICLE_COUNT; ++i) {
                const p = PARTICLES[i]
                const px = p.x * width
                const py = ((p.y + time * p.speed * 0.45) % 1.2 - 0.1) * height
                const len = minDim * (0.04 + p.size * 0.015 + energy.level * 0.04)
                ctx.strokeStyle = toCSS(colors.accent, 0.12 + energy.mid * 0.12)
                ctx.lineWidth = 1.1
                ctx.beginPath()
                ctx.moveTo(px, py)
                ctx.lineTo(px, py + len)
                ctx.stroke()
            }
        } else if (emotion === 'uncertain') {
            // Drifting off-axis suspended arcs that never settle
            for (let i = 0; i < 4; ++i) {
                const radius = minDim * (0.18 + i * 0.11 + energy.mid * 0.05)
                const start = time * (i % 2 ? 0.25 : -0.2) + i * 1.4
                ctx.strokeStyle = toCSS(colors.accent, 0.11 + beatPulse * 0.08)
                ctx.lineWidth = 1.25
                ctx.beginPath()
                ctx.arc(cx + Math.sin(time * 0.3 + i) * 24, cy + Math.cos(time * 0.25 + i) * 18, radius, start, start + Math.PI * 0.85)
                ctx.stroke()
            }
        } else if (emotion === 'frustrated') {
            // Tight rhythmic tension lines compressing inward on beats
            const lines = 7
            for (let i = 0; i < lines; ++i) {
                const spread = (i - (lines - 1) / 2) / lines
                const y = cy + spread * height * (0.65 - beatPulse * 0.08)
                const jitter = Math.sin(time * 7 + i * 2.1) * (4 + energy.mid * 18)
                ctx.strokeStyle = toCSS(colors.accent, 0.10 + energy.mid * 0.18)
                ctx.lineWidth = 1 + beatPulse * 1.5
                ctx.beginPath()
                ctx.moveTo(width * 0.08, y)
                ctx.lineTo(cx, y + jitter)
                ctx.lineTo(width * 0.92, y)
                ctx.stroke()
            }
        } else if (emotion === 'doom') {
            // Subterranean pulsing pressure rings + oppressive crimson vignette
            for (let i = 0; i < 3; ++i) {
                const phase = (time * 0.22 + i / 3) % 1
                const radius = phase * minDim * 0.85
                const alpha = (1 - phase) * (0.24 + energy.bass * 0.25)
                ctx.strokeStyle = toCSS(colors.accent, alpha)
                ctx.lineWidth = 2 + (1 - phase) * 3
                ctx.beginPath()
                ctx.arc(cx, cy, radius, 0, Math.PI * 2)
                ctx.stroke()
            }
        } else {
            // Calm: slow meditative drifting motes
            for (let i = 0; i < 18; ++i) {
                const p = PARTICLES[i]
                const px = ((p.x + time * p.speed * 0.03) % 1) * width
                const py = p.y * height + Math.sin(time * 0.5 + p.phase) * 16
                ctx.fillStyle = toCSS(colors.accent, 0.11 + energy.level * 0.12)
                ctx.beginPath()
                ctx.arc(px, py, p.size * 1.1, 0, Math.PI * 2)
                ctx.fill()
            }
        }

        // 4. Subtle organic sonic horizon line reacting to live audio energy
        if (energy.level > 0.01 || beatPulse > 0.01) {
            ctx.beginPath()
            const waveAmp = minDim * (0.018 + energy.level * 0.065 + beatPulse * 0.025)
            const freq = emotion === 'frustrated' ? 7 : emotion === 'doom' ? 2.2 : 3.6
            for (let x = 0; x <= width; x += Math.max(12, width / 60)) {
                const norm = x / width
                const envelope = Math.sin(norm * Math.PI)
                const y = cy + Math.sin(norm * Math.PI * freq + time * 3.2) * waveAmp * envelope
                    + Math.sin(norm * Math.PI * freq * 2.1 - time * 2.1) * waveAmp * 0.35 * envelope
                if (x === 0) ctx.moveTo(x, y)
                else ctx.lineTo(x, y)
            }
            ctx.strokeStyle = toCSS(colors.accent, 0.14 + energy.level * 0.22)
            ctx.lineWidth = 1.5
            ctx.stroke()
        }

        // 5. Trigger word shockwave
        if (shockwave > 0.01) {
            const progress = 1 - shockwave
            const radius = minDim * (0.08 + progress * 0.78)
            ctx.strokeStyle = toCSS(colors.accent, shockwave * 0.65)
            ctx.lineWidth = 2 + shockwave * 6
            ctx.beginPath()
            ctx.arc(cx, cy, radius, 0, Math.PI * 2)
            ctx.stroke()
        }

        ctx.restore()
    }

    // 6. Deep atmospheric edge vignette (intensifies in doom/sad)
    const vignetteAlpha = mood.doom ? 0.72 : 0.36 + severity * 0.22
    const vignette = ctx.createRadialGradient(cx, cy, minDim * 0.25, cx, cy, Math.max(width, height) * 0.75)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, mood.doom ? `rgba(40,0,6,${vignetteAlpha})` : `rgba(0,0,0,${vignetteAlpha})`)
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, width, height)
}

// Wrap phrase words into balanced lines for canvas video rendering
const layoutWords = (ctx, words, maxWidth, spaceWidth) => {
    const lines = []
    let line = []
    let lineWidth = 0

    words.forEach((word, index) => {
        const display = word.trigger ? word.text.toUpperCase() : word.text
        const width = ctx.measureText(display).width
        if (line.length && lineWidth + spaceWidth + width > maxWidth) {
            lines.push({ words: line, width: lineWidth })
            line = []
            lineWidth = 0
        }
        line.push({ word, index, display, width })
        lineWidth += (line.length > 1 ? spaceWidth : 0) + width
    })
    if (line.length) {
        lines.push({ words: line, width: lineWidth })
    }
    return lines
}

// Render a complete video frame (atmosphere + karaoke phrase / title / verdict)
export const drawVideoFrame = (ctx, width, height, frame) => {
    drawAtmosphere(ctx, width, height, frame)

    const { scene = 'phrase', mood = { valence: 0, severity: 0, doom: false, emotion: 'calm' } } = frame
    const colors = paletteFor(mood)
    const fontFamily = '"Work Sans", system-ui, -apple-system, sans-serif'

    ctx.save()
    ctx.textBaseline = 'middle'

    if (scene === 'title') {
        const title = (frame.title || 'Teas & Seas').toUpperCase()
        const fontSize = Math.round(Math.min(width * 0.068, 76))
        ctx.font = `800 ${fontSize}px ${fontFamily}`
        ctx.fillStyle = toCSS(colors.ink)
        ctx.textAlign = 'center'
        const maxWidth = width * 0.82
        const words = title.split(/\s+/).map(text => ({ text }))
        const lines = layoutWords(ctx, words, maxWidth, ctx.measureText(' ').width)
        const lineHeight = fontSize * 1.15
        const startY = height * 0.5 - ((lines.length - 1) * lineHeight) / 2
        lines.forEach((line, idx) => {
            ctx.fillText(line.words.map(w => w.display).join(' '), width * 0.5, startY + idx * lineHeight)
        })
        ctx.restore()
        return
    }

    if (scene === 'verdict' && frame.overall) {
        const { overall } = frame
        ctx.textAlign = 'center'
        ctx.font = `600 ${Math.round(height * 0.028)}px ${fontFamily}`
        ctx.fillStyle = toCSS(colors.ink, 0.65)
        ctx.fillText('THE VERDICT', width * 0.5, height * 0.30)

        ctx.font = `900 ${Math.round(height * 0.11)}px ${fontFamily}`
        ctx.fillStyle = toCSS(colors.accent)
        ctx.fillText((overall.label || '').toUpperCase(), width * 0.5, height * 0.44)

        ctx.font = `500 ${Math.round(height * 0.034)}px ${fontFamily}`
        ctx.fillStyle = toCSS(colors.ink, 0.9)
        ctx.fillText(overall.summary || '', width * 0.5, height * 0.56, width * 0.8)

        // Balance meter bar
        const barW = width * 0.46
        const barH = 8
        const barX = (width - barW) * 0.5
        const barY = height * 0.67
        const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0)
        grad.addColorStop(0, 'rgb(255,24,48)')
        grad.addColorStop(0.5, 'rgb(143,163,199)')
        grad.addColorStop(1, 'rgb(255,209,102)')
        ctx.fillStyle = grad
        ctx.fillRect(barX, barY, barW, barH)

        const needleX = barX + clamp((overall.balance + 1) * 0.5, 0, 1) * barW
        ctx.fillStyle = toCSS(colors.ink)
        ctx.fillRect(needleX - 2.5, barY - 7, 5, barH + 14)

        ctx.restore()
        return
    }

    // Karaoke phrase scene — ONLY the words being read out
    const { phrase, wordIndex = -1, beatPulse = 0, time = 0 } = frame
    if (!phrase || !phrase.words || !phrase.words.length) {
        ctx.restore()
        return
    }

    const isLong = phrase.text.length > 90
    const weight = Math.round(mood.doom ? 900 : clamp(480 - (mood.valence || 0) * 160 + (mood.severity || 0) * 200, 300, 900))
    const fontSize = Math.round((isLong ? 0.044 : 0.062) * width)
    const scale = 1 + beatPulse * (mood.doom ? 0.032 : 0.016)

    ctx.translate(width * 0.5, height * 0.5)
    ctx.scale(scale, scale)
    ctx.translate(-width * 0.5, -height * 0.5)

    ctx.font = `${weight} ${fontSize}px ${fontFamily}`
    const spaceWidth = ctx.measureText(' ').width * 1.05
    const maxWidth = width * 0.82
    const lines = layoutWords(ctx, phrase.words, maxWidth, spaceWidth)
    const lineHeight = fontSize * 1.24
    const startY = height * 0.5 - ((lines.length - 1) * lineHeight) / 2

    ctx.textAlign = 'left'
    lines.forEach((line, lineIdx) => {
        let x = (width - line.width) * 0.5
        const y = startY + lineIdx * lineHeight

        line.words.forEach(item => {
            const { word, index, display, width: w } = item
            const isNow = index === wordIndex
            const isSung = index < wordIndex
            const isHappy = word.score > 0.4
            const isUnhappy = word.score < -0.4
            const isTrigger = !!word.trigger

            ctx.save()
            if (isTrigger) {
                ctx.font = `900 ${fontSize}px ${fontFamily}`
            }

            let drawX = x
            let drawY = y
            if (isNow && isTrigger) {
                drawX += Math.sin(time * 55) * 4
                ctx.fillStyle = toCSS(colors.ink)
                ctx.fillRect(drawX - 8, drawY - fontSize * 0.58, w + 16, fontSize * 1.16)
                ctx.fillStyle = toCSS(colors.background)
            } else if (isNow) {
                drawY -= fontSize * 0.04
                ctx.shadowColor = toCSS(colors.accent, 0.75)
                ctx.shadowBlur = fontSize * 0.45
                ctx.fillStyle = isHappy ? 'rgb(255,209,102)' : isUnhappy ? 'rgb(255,82,82)' : toCSS(colors.accent)
            } else if (isSung) {
                ctx.fillStyle = isTrigger ? 'rgb(255,24,48)'
                    : isHappy ? 'rgb(255,209,102)'
                    : isUnhappy ? 'rgb(255,82,82)'
                    : toCSS(colors.ink, 0.86)
            } else {
                ctx.fillStyle = toCSS(colors.ink, 0.28)
            }

            if (mood.doom && !isTrigger) {
                ctx.fillStyle = 'rgba(255,0,40,0.45)'
                ctx.fillText(display, drawX + 2.5, drawY)
                ctx.fillStyle = 'rgba(0,160,255,0.22)'
                ctx.fillText(display, drawX - 2.5, drawY)
                ctx.fillStyle = isNow ? toCSS(colors.accent) : isSung ? toCSS(colors.ink, 0.88) : toCSS(colors.ink, 0.3)
            }

            ctx.fillText(display, drawX, drawY)

            if (isHappy && (isNow || isSung)) {
                ctx.fillRect(drawX, drawY + fontSize * 0.48, w, Math.max(2, fontSize * 0.055))
            }
            ctx.restore()

            x += w + spaceWidth
        })
    })

    ctx.restore()
}
