// What you see.
// The karaoke words, the colours of the room and the map of the contract
// all take their cue from the same scores as the music

import { elements } from './elements'
import { toCSS, clamp, prefersReducedMotion } from './utils'
import { PALETTE, shadeColour, drawAtmosphere } from './stage-renderer'

// the colour of a single phrase or word on the scale of bad to good
export const colourFor = (valence, doom = false) => shadeColour(PALETTE.accent, { valence: clamp(valence, -1, 1), doom })

// Live atmospheric stage state
let stageFrame = null
let energyProvider = () => ({ level: 0, bass: 0, mid: 0, high: 0 })
let targetMood = { valence: 0, severity: 0, doom: false, emotion: 'calm' }
let liveMood = { valence: 0, severity: 0, doom: false, emotion: 'calm' }
let beatPulse = 0
let shockwave = 0
let stageStart = 0

// redecorate the room
export const paintMood = mood => {
    targetMood = {
        valence: clamp(mood.valence || 0, -1, 1),
        severity: clamp(mood.severity || 0, 0, 1),
        doom: !!mood.doom,
        emotion: mood.emotion || (mood.doom ? 'doom' : 'calm')
    }
    const { style, classList } = document.documentElement
    const accent = shadeColour(PALETTE.accent, targetMood)
    style.setProperty('--background', toCSS(shadeColour(PALETTE.background, targetMood)))
    style.setProperty('--ink', toCSS(shadeColour(PALETTE.ink, targetMood)))
    style.setProperty('--accent', toCSS(accent))
    style.setProperty('--glow', toCSS(accent, 0.14 + targetMood.severity * 0.28))
    // the worse it gets the heavier the type
    style.setProperty('--weight', Math.round(targetMood.doom ? 900 : 480 - targetMood.valence * 160 + targetMood.severity * 200))
    classList.toggle('doom', !!targetMood.doom)
    classList.toggle('good', targetMood.valence > 0.15)
    classList.toggle('bad', targetMood.valence < -0.15)
}

export const clearMood = () => {
    stopStage()
    targetMood = { valence: 0, severity: 0, doom: false, emotion: 'calm' }
    liveMood = { ...targetMood }
    const { style, classList } = document.documentElement
    ;['--background', '--ink', '--accent', '--glow', '--weight'].forEach(name => style.removeProperty(name))
    classList.remove('doom', 'good', 'bad')
}

export const triggerImpact = () => {
    shockwave = 1
}

export const startStage = (getEnergy = energyProvider) => {
    energyProvider = getEnergy
    const canvas = elements.stage
    if (!canvas) return
    canvas.classList.add('active')
    if (stageFrame !== null) return
    stageStart = performance.now()

    const render = now => {
        stageFrame = requestAnimationFrame(render)
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const width = window.innerWidth
        const height = window.innerHeight
        if (!width || !height) return
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio)
            canvas.height = Math.round(height * ratio)
        }
        const ctx = canvas.getContext('2d')
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0)

        // Smoothly glide visual mood toward the target mood
        liveMood.valence += (targetMood.valence - liveMood.valence) * 0.06
        liveMood.severity += (targetMood.severity - liveMood.severity) * 0.06
        liveMood.doom = targetMood.doom
        liveMood.emotion = targetMood.emotion

        beatPulse *= 0.90
        shockwave *= 0.93

        drawAtmosphere(ctx, width, height, {
            time: (now - stageStart) / 1000,
            mood: liveMood,
            energy: energyProvider(),
            beatPulse,
            shockwave,
            reducedMotion: prefersReducedMotion()
        })
    }
    stageFrame = requestAnimationFrame(render)
}

export const stopStage = () => {
    if (stageFrame !== null) {
        cancelAnimationFrame(stageFrame)
        stageFrame = null
    }
    beatPulse = 0
    shockwave = 0
    const canvas = elements.stage
    if (canvas) {
        canvas.classList.remove('active')
        const ctx = canvas.getContext('2d')
        ctx && ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
}

const wordClasses = word => {
    const classes = ['word']
    word.score > 0.4 && classes.push('happy')
    word.score < -0.4 && classes.push('unhappy')
    word.trigger && classes.push('trigger')
    return classes.join(' ')
}

// put a phrase on screen ready to be sung
export const showPhrase = (phrases, index) => {
    const phrase = phrases[index]
    const previous = phrases[index - 1]
    const next = phrases[index + 1]

    elements.before.textContent = previous ? previous.text : ''
    elements.after.textContent = next ? next.text : ''

    const fragment = document.createDocumentFragment()
    phrase.words.forEach(word => {
        const span = document.createElement('span')
        span.className = wordClasses(word)
        span.textContent = word.text
        fragment.appendChild(span)
        fragment.appendChild(document.createTextNode(' '))
    })
    elements.ticker.replaceChildren(fragment)
    // long phrases get smaller type so that they still fit
    elements.ticker.classList.toggle('long', phrase.text.length > 90)

    // why the music sounds the way it does
    elements.data.replaceChildren()
    phrase.categories.slice(0, 3).forEach(category => {
        const chip = document.createElement('span')
        chip.className = 'chip'
        chip.textContent = category
        elements.data.appendChild(chip)
    })
    if (phrase.uncertainty > 0.4) {
        const uncertain = document.createElement('span')
        uncertain.className = 'chip'
        uncertain.textContent = 'Needs context'
        uncertain.title = (phrase.issues || []).join('; ')
        elements.data.appendChild(uncertain)
    } else if (phrase.beneficiary !== 'neutral') {
        const who = document.createElement('span')
        who.className = 'who'
        who.textContent = phrase.beneficiary === 'you' ? 'Good for you' : phrase.doom ? 'Doom' : 'Good for them'
        elements.data.appendChild(who)
    }
    if (phrase.reason || phrase.evidence?.length || phrase.issues?.length) {
        const details = document.createElement('details')
        details.className = 'clause-evidence'
        const summary = document.createElement('summary')
        summary.textContent = 'Why this reading?'
        details.appendChild(summary)
        const explanation = document.createElement('p')
        explanation.textContent = [phrase.reason, ...(phrase.issues || [])].filter(Boolean).join(' ')
        details.appendChild(explanation)
        const seen = new Set()
        ;(phrase.evidence || []).forEach(span => {
            if (seen.has(`${span.start}:${span.end}`)) return
            seen.add(`${span.start}:${span.end}`)
            const quote = document.createElement('blockquote')
            quote.textContent = span.quote
            if (span.section || span.pages?.length) {
                const source = document.createElement('cite')
                source.textContent = [span.section ? `Clause ${span.section}` : '', span.pages?.length ? `Page ${span.pages.join(', ')}` : ''].filter(Boolean).join(' · ')
                quote.appendChild(source)
            }
            details.appendChild(quote)
        })
        elements.data.appendChild(details)
    }
}

// light up the word being spoken and everything before it
export const showWord = wordIndex => {
    const spans = elements.ticker.children
    for (let i = 0; i < spans.length; ++i) {
        spans[i].classList.toggle('sung', i < wordIndex)
        spans[i].classList.toggle('now', i === wordIndex)
    }
}

// a nudge on every beat
export const pulse = (beat, heavy) => {
    beatPulse = beat === 0 ? (heavy ? 1 : 0.72) : 0.36
    elements.ticker.classList.toggle('tick', beat % 2 === 0)
    elements.ticker.classList.toggle('tock', beat % 2 === 1)
    if (prefersReducedMotion() || !elements.ticker.animate) {
        return
    }
    const size = beat === 0 ? (heavy ? 1.04 : 1.02) : 1.008
    elements.ticker.animate(
        [{ transform: `scale(${size})` }, { transform: 'scale(1)' }],
        { duration: heavy ? 600 : 220, easing: 'ease-out' }
    )
}

// The map of the contract : every phrase is a bar, rising when it is good
// for you and sinking when it is not. It doubles as the seek bar
let layout = []

export const drawStrip = (phrases, position = -1) => {
    const canvas = elements.strip
    const ratio = window.devicePixelRatio || 1
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) {
        return
    }
    if (canvas.width !== Math.round(width * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
    }
    const context = canvas.getContext('2d')
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)

    const total = phrases.reduce((sum, phrase) => sum + phrase.words.length, 0)
    const middle = height / 2
    let x = 0
    layout = []

    context.fillStyle = 'rgba(255,255,255,0.15)'
    context.fillRect(0, middle - 0.5, width, 1)

    phrases.forEach((phrase, index) => {
        const size = phrase.words.length / total * width
        const reach = Math.max(1.5, Math.abs(phrase.valence) * (middle - 2))
        const played = position < 0 || index <= position
        context.fillStyle = toCSS(colourFor(phrase.valence, phrase.doom), played ? 1 : 0.4)
        // leave a hairline between phrases when there is room for one
        const gap = size > 3 ? 1 : 0
        if (phrase.valence >= 0) {
            context.fillRect(x, middle - reach, size - gap, reach)
        } else {
            context.fillRect(x, middle, size - gap, phrase.doom ? middle : reach)
        }
        layout.push(x)
        if (index === position) {
            context.fillStyle = '#fff'
            context.fillRect(x, 0, Math.max(2, size - gap), 2)
            context.fillRect(x, height - 2, Math.max(2, size - gap), 2)
        }
        x += size
    })

    canvas.setAttribute('aria-valuemax', phrases.length - 1)
    canvas.setAttribute('aria-valuenow', Math.max(0, position))
}

// which phrase is under this point of the strip?
export const phraseAt = clientX => {
    const bounds = elements.strip.getBoundingClientRect()
    const x = clientX - bounds.left
    let index = layout.length - 1
    while (index > 0 && layout[index] > x) {
        index--
    }
    return Math.max(0, index)
}
