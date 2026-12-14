// Positions are in sixteenths. Dots are rests, digits are stroke weights.
// Rows can have different cycles: e.g. a two-bar clave against four bars
// of hand drums. Keep the pitched timpani on their own MIDI channel.
export const DRUM_NOTES = {
    kick: 36, granCassa: 35, frame: 64, conga: 62, slap: 63,
    snare: 38, rim: 37, tom: 47, floorTom: 41, wood: 77, clave: 75,
    shaker: 70, tambourine: 54, cymbal: 49, triangle: 81, gong: 52
}

const patterns = {
    // Breathing in long arcs. Leave the piano alone on the first downbeat.
    calm: {
        frame: ['.... .... 4... ....', '5... .... ...3 ....', '.... ..4. .... 3...', '4... .... .... ....'],
        wood:  ['.... ..3. .... .2..', '.... .... .3.. ....', '...3 .... .... ..2.', '.... ..3. .... ....'],
        shaker: ['..2. .... ..3. ....', '.... ..3. .... ..2.'],
        triangle: ['.... .... .... ....', '.... .... .... ....', '4... .... .... ....', '.... .... .... ....']
    },
    // A rocking, slightly late hand-drum groove with a rim backbeat.
    happy: {
        kick: ['7... .... 5... ....', '7... ..4. .... ....', '6... .... ..5. ....', '7... .... 5... ....'],
        rim: ['.... 6... .... 7...', '.... 6... ...2 6...'],
        conga: ['...5 ..4. .... ..4.', '.... ...4 .5.. ..3.', '...4 ..5. .... .4..', '.... ..5. .... ....'],
        slap: ['.... .... ...4 ....', '...4 .... .... ...3'],
        shaker: ['2.5. 3.4. 2.5. 3.4.', '2.5. .23. 2.5. ..43'],
        tambourine: ['.... .... .... ....', '.... .... .... 4...']
    },
    // The clave leads, the two hands answer across the bar line.
    celebrating: {
        clave: ['6..5 ..6. .... ....', '.... 5... 6... ....'],
        kick: ['8... ..5. 7... ....', '8... .... 6..5 ....', '8... .... 6... ..5.', '8... ..6. 7... ....'],
        conga: ['.... ..4. .... 5..4', '..5. .... .4.. ..6.', '.... .4.. ..6. ..4.', '...5 .... .5.. ....'],
        slap: ['..4. ...6 ..4. ....', '...4 ..5. ...6 ....'],
        snare: ['.... 6... .... 7...', '.... 6..2 .... 7...'],
        shaker: ['3.5. 3.5. 3.5. 3.54', '3.5. 3.54 3.5. 3.5.'],
        tambourine: ['.... 5... .... 6..3', '..3. 5... ..3. 6...']
    },
    // The clock loses a tick, then tries to catch up. No reliable downbeat.
    uncertain: {
        wood: ['..5. ..4. ..3. ....', '.... .5.. .4.. .32.', '..4. ..4. .... ..5.', '.4.. .3.. .... ....'],
        rim: ['.... .... ...2 .4..', '...3 .... .... ....'],
        frame: ['.... ...4 .... ....', '.... .... ..4. ....', '...4 .... .... .3..', '.... .... .... ....'],
        shaker: ['.... ..2. .... ....', '.... .... ...3 ..2.']
    },
    // The second footfall drags behind the first, then fades away.
    sad: {
        frame: ['5... .... 3... ....', '4... .... .... ....', '5... .... .3.. ....', '4... .... .... ....'],
        floorTom: ['.... .... .... ....', '.... .... 4... ....'],
        cymbal: ['.... .... .... ....', '.... .... .... ....', '2... .... .... ....', '.... .... .... ....']
    },
    // Five + five + six over four. In the answers the snare cuts in early.
    frustrated: {
        kick: ['8... .7.. ..7. ....', '8... .6.. ..7. ..5.', '8... .7.. ..7. ....', '8..5 ..6. ..7. ....'],
        tom: ['...5 .... 6... .5..', '..5. .... 5... ....'],
        floorTom: ['.... .... .... ..7.', '.... ...6 .... 6...'],
        snare: ['.... 7..2 .... 8..3', '...7 ..3. ...8 ..3.', '.... 8.2. .3.. 8...', '...7 ...4 ...8 ....'],
        rim: ['..4. ..5. .4.. ...5', '.4.. .... .5.. .4..'],
        shaker: ['5.3. .5.3 ..5. 3.3.', '5..3 .5.. 3.5. ..3.']
    },
    // Paired impacts and a long wait. Each answer arrives a little later.
    doom: {
        granCassa: ['9... .... .... ....', '.... .... .8.. ....', '9... .... .... ....', '.... .... ...9 ....'],
        floorTom: ['..6. .... ..5. ....', '6... .... ...5 ....', '..6. .... ...5 ....', '6.4. .... .... ....'],
        gong: ['7... .... .... ....', '.... .... .... ....', '.... .... .... ....', '.... .... ...5 ....']
    }
}

// End a four-bar thought with a different gesture for each mood.
const answers = {
    calm: [['wood', 13, 3], ['frame', 14.5, 2]],
    happy: [['slap', 12, 5], ['conga', 13.5, 4], ['slap', 14.5, 6]],
    celebrating: [['snare', 12, 7], ['tom', 13, 5], ['slap', 14, 6], ['floorTom', 15, 7]],
    uncertain: [['rim', 13, 3], ['rim', 13.75, 2]],
    sad: [],
    frustrated: [['snare', 12, 4], ['snare', 12.5, 5], ['tom', 13, 6], ['tom', 14, 7], ['floorTom', 15, 8]],
    doom: []
}

export const percussionFor = ({ emotion, bar, form, pivot, severity = 0, lead = [] }) => {
    const sparse = form === 'contrast'
    const building = form === 'development'
    const turn = bar % 4 === 3 && !sparse && emotion !== 'doom'
    const reply = bar % 8 >= 4
    const intensity = (building ? 1.08 : sparse ? 0.68 : form === 'return' ? 0.96 : 0.9)
        * (1 + 0.1 * severity)
    const hits = []
    const takes = {}
    const hit = (track, at, weight) => {
        const take = takes[track] ?? bar
        takes[track] = take + 1
        // Ease off around the narrator's consonants. Keep the low pulse.
        const duck = ['snare', 'rim', 'clave', 'tambourine', 'wood'].includes(track)
            && lead.some(note => Math.abs(note.at - at) < 0.35)
        const velocity = Math.min(1, weight / 9 * intensity * (duck ? 0.74 : 1))
        hits.push({ track, midi: DRUM_NOTES[track], at, length: Math.min(0.45, 16 - at), velocity, take })
    }

    for (const [track, cycle] of Object.entries(patterns[emotion])) {
        if (sparse && !['frame', 'wood', 'rim', 'conga', 'floorTom', 'granCassa'].includes(track)) continue
        // In the second four bars the upper instruments trade their
        // questions and answers while the low pattern stays recognisable.
        const swap = reply && ['wood', 'rim', 'shaker', 'conga', 'slap', 'snare', 'tambourine', 'tom'].includes(track)
        const row = cycle[(swap ? (bar ^ 1) : bar) % cycle.length].replaceAll(' ', '')
        for (let step = 0; step < 16; step++) {
            if (row[step] === '.' || (turn && step >= 12)) continue
            // A qualification interrupts the pulse; the suspended harmony
            // resolves at step 8 and the players find one another again.
            if (pivot && step < 8 && emotion !== 'doom') continue
            const sway = emotion === 'happy' && step % 4 === 2 ? 0.27
                : emotion === 'calm' && step % 4 === 2 ? 0.4
                : emotion === 'sad' && step >= 8 ? 0.22 : 0
            hit(track, step + sway, Number(row[step]))
        }
    }
    if (turn && !reply) answers[emotion].forEach(args => hit(...args))
    if (reply && !sparse && !pivot) {
        if (emotion === 'sad' && bar % 4 === 0) hit('floorTom', 10, 3)
        if (emotion === 'doom' && bar % 4 === 2) hit('tom', 12.5, 3)
    }
    if (pivot && emotion !== 'doom') {
        hit('cymbal', 0, 4)
        hit('rim', 7.5, 3)
    } else if (emotion === 'sad' && !sparse && bar % 2 === 1) {
        // An echo of the low drum, slowing to a stop.
        if (!turn) [3, 2, 1].forEach((v, i) => hit('frame', [12, 13.25, 15][i], v))
    } else if (emotion === 'celebrating' && !sparse && bar % 4 === 0) {
        hit('cymbal', 0, 5)
    }
    if (building && !pivot && !turn) {
        if (emotion === 'happy') hit('clave', 7, 4)
        if (emotion === 'celebrating') [3, 4, 5].forEach((v, i) => hit('tom', 12 + i * 4 / 3, v))
        if (emotion === 'frustrated') hit('snare', 10.5, 3)
        if (emotion === 'uncertain') hit('wood', 7.5, 2)
    }

    // An important word can interrupt a groove. Clear the pickup into it.
    // On a stressed promise, let the responding hand play in the next gap.
    const stress = lead.find(note => note.accent && note.at >= (pivot ? 8 : 1))
    if (stress) {
        if (emotion === 'happy' || emotion === 'celebrating') {
            const at = stress.at + 1.5
            if (at < (turn ? 12 : 16) && !sparse && !lead.some(note => Math.abs(note.at - at) < 0.5)
                && !hits.some(hit => hit.track === 'slap' && Math.abs(hit.at - at) < 1)) {
                hit('slap', at, 5)
            }
        } else {
            return hits.filter(hit => hit.at === 0 || hit.at <= stress.at - 1.5 || hit.at >= stress.at)
                .sort((a, b) => a.at - b.at)
        }
    }
    return hits.sort((a, b) => a.at - b.at)
}
