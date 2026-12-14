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

// Draw a restrained, high-contrast atmospheric backdrop so typography always stays crisp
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
    const severity = clamp(mood.severity || 0, 0, 1)
    const cx = width * 0.5
    const cy = height * 0.5
    const minDim = Math.min(width, height)

    // 1. Deep base room fill
    ctx.fillStyle = toCSS(colors.background)
    ctx.fillRect(0, 0, width, height)

    // 2. Subtle, slow-breathing ambient glow behind the room (kept muted so text pops)
    const driftX = reducedMotion ? 0 : Math.sin(time * 0.22) * width * 0.04
    const driftY = reducedMotion ? 0 : Math.cos(time * 0.17) * height * 0.03
    const glowRadius = minDim * (0.62 + (energy.bass || 0) * 0.12 + beatPulse * 0.06)
    const glowAlpha = clamp(0.10 + severity * 0.08 + (energy.level || 0) * 0.08 + beatPulse * 0.04, 0.06, 0.24)

    const radial = ctx.createRadialGradient(cx + driftX, cy + driftY, 0, cx + driftX, cy + driftY, glowRadius)
    radial.addColorStop(0, toCSS(colors.accent, glowAlpha))
    radial.addColorStop(0.6, toCSS(colors.accent, glowAlpha * 0.25))
    radial.addColorStop(1, toCSS(colors.background, 0))
    ctx.fillStyle = radial
    ctx.fillRect(0, 0, width, height)

    // 3. Soft edge vignette (deepens gently in doom or on trigger impacts)
    const impactBoost = reducedMotion ? 0 : shockwave * 0.22
    const vignetteAlpha = clamp((mood.doom ? 0.62 : 0.32 + severity * 0.18) + impactBoost, 0.25, 0.8)
    const vignette = ctx.createRadialGradient(cx, cy, minDim * 0.28, cx, cy, Math.max(width, height) * 0.78)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, mood.doom || shockwave > 0.1
        ? `rgba(45,0,8,${vignetteAlpha})`
        : `rgba(0,0,0,${vignetteAlpha})`)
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
