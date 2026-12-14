// The whole contract, once it has been sung.
// Every phrase that matters is coloured by what it does to you, and a map
// down the side shows where the trouble is so that you can jump straight to it

import { elements } from './elements'
import { colourFor } from './visuals'
import { toCSS, clamp } from './utils'

// phrases nearer to neutral than this are left as plain text
const SIGNIFICANT = 0.15
const UNSURE = 0.6

// the swatches in the key
const KINDS = {
    for: { label: 'In your favour', colour: colourFor(0.8) },
    against: { label: 'Against you', colour: colourFor(-0.6) },
    doom: { label: 'Doom', colour: colourFor(-1, true) },
    unclear: { label: 'Needs context', colour: colourFor(0) }
}

// what is shown, and where each line of it sits once it has been laid out
let segments = []
let marks = []
let frame = null

const kindOf = phrase => phrase.doom ? 'doom'
    : phrase.valence < -SIGNIFICANT ? 'against'
    : phrase.valence > SIGNIFICANT ? 'for'
    : phrase.confidence < UNSURE ? 'unclear'
    : null

const describe = (phrase, kind) => [KINDS[kind].label, phrase.reason || phrase.categories?.[0]]
    .filter(Boolean).join(': ')

const plainText = text => {
    // whitespace alone is not worth measuring
    if (!text.trim()) {
        return document.createTextNode(text)
    }
    const span = document.createElement('span')
    span.textContent = text
    segments.push({ element: span, colour: null })
    return span
}

const markedText = (text, phrase, kind) => {
    const mark = document.createElement('mark')
    // the key's colour says which way it cuts, the strength how hard
    const { colour } = KINDS[kind]
    const strength = clamp(Math.max(Math.abs(phrase.valence), phrase.severity), 0.25, 1)
    mark.className = kind
    mark.textContent = text
    mark.title = describe(phrase, kind)
    mark.style.setProperty('--tint', toCSS(colour, kind === 'unclear' ? 0 : 0.12 + strength * 0.4))
    mark.style.setProperty('--edge', toCSS(colour))
    // uncertainty is common in long documents, so it must not drown out the rest
    segments.push({ element: mark, colour, faint: kind === 'unclear' })
    return mark
}

const showKey = () => {
    elements.contractKey.replaceChildren(...Object.values(KINDS).map(({ label, colour }) => {
        const item = document.createElement('li')
        item.textContent = label
        item.style.setProperty('--edge', toCSS(colour))
        return item
    }))
}

// Lay the contract out with each significant phrase marked up
export const showContract = ({ document: contract, phrases }) => {
    const { text } = contract
    const fragment = new DocumentFragment()
    segments = []
    marks = []
    let at = 0
    let plainFrom = 0

    ;[...phrases].sort((a, b) => a.start - b.start).forEach(phrase => {
        const kind = kindOf(phrase)
        // neutral phrases join the plain text around them, and overlaps are skipped
        if (!kind || phrase.start < at) {
            return
        }
        plainFrom < phrase.start && fragment.append(plainText(text.slice(plainFrom, phrase.start)))
        fragment.append(markedText(text.slice(phrase.start, phrase.end), phrase, kind))
        at = plainFrom = phrase.end
    })
    plainFrom < text.length && fragment.append(plainText(text.slice(plainFrom)))

    showKey()
    elements.contractText.replaceChildren(fragment)
    elements.contractText.scrollTop = 0
    requestAnimationFrame(measureContract)
}

// Find where every line of every segment ended up, relative to the top of the contract
export const measureContract = () => {
    const view = elements.contractText
    if (!segments.length || !view.clientHeight) {
        return
    }
    const bounds = view.getBoundingClientRect()
    const top = bounds.top - view.scrollTop
    marks = segments.flatMap(({ element, colour, faint }) => [...element.getClientRects()].map(rect => ({
        x: rect.left - bounds.left,
        y: rect.top - top,
        width: rect.width,
        height: rect.height,
        colour,
        faint
    })))
    drawMap()
}

const scaleOf = () => elements.contractMap.clientHeight / Math.max(1, elements.contractText.scrollHeight)

// The minimap : the contract in miniature, with a window showing what is in view
const drawMap = () => {
    frame = null
    const canvas = elements.contractMap
    const view = elements.contractText
    const ratio = window.devicePixelRatio || 1
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) {
        return
    }
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
    }
    const context = canvas.getContext('2d')
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)

    const scale = scaleOf()
    const across = width / Math.max(1, view.clientWidth)
    const ink = getComputedStyle(canvas).color

    // plain lines first so that the marked ones sit on top of them
    context.fillStyle = ink
    context.globalAlpha = 0.18
    marks.forEach(mark => mark.colour || context.fillRect(mark.x * across, mark.y * scale, mark.width * across, Math.max(0.5, mark.height * scale * 0.6)))
    context.globalAlpha = 1
    // then the uncertain ones, and the terms that matter over everything
    ;[true, false].forEach(faint => marks.forEach(mark => {
        if (mark.colour && !!mark.faint === faint) {
            context.fillStyle = toCSS(mark.colour, faint ? 0.3 : 1)
            context.fillRect(mark.x * across, mark.y * scale, Math.max(1, mark.width * across), Math.max(1.5, mark.height * scale * 0.8))
        }
    }))

    // the part of the contract that is on screen
    const y = view.scrollTop * scale
    const visible = Math.max(4, view.clientHeight * scale)
    context.fillStyle = ink
    context.globalAlpha = 0.1
    context.fillRect(0, y, width, visible)
    context.globalAlpha = 0.6
    context.strokeStyle = ink
    context.strokeRect(0.5, y + 0.5, width - 1, visible - 1)
    context.globalAlpha = 1
}

const redrawMap = () => {
    frame = frame || requestAnimationFrame(drawMap)
}

// centre the contract on the part of the map that was pointed at
const seekMap = event => {
    const view = elements.contractText
    const bounds = elements.contractMap.getBoundingClientRect()
    view.scrollTop = (event.clientY - bounds.top) / scaleOf() - view.clientHeight / 2
}

export const initContract = () => {
    const map = elements.contractMap
    elements.contractText.addEventListener('scroll', redrawMap, { passive: true })
    new ResizeObserver(measureContract).observe(elements.contractText)

    map.addEventListener('pointerdown', event => {
        seekMap(event)
        map.setPointerCapture(event.pointerId)
    })
    map.addEventListener('pointermove', event => map.hasPointerCapture(event.pointerId) && seekMap(event))
    // scrolling over the map scrolls the contract
    map.addEventListener('wheel', event => {
        event.preventDefault()
        elements.contractText.scrollTop += event.deltaY
    }, { passive: false })
}
