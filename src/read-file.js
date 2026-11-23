// Getting the words out of things.
// Presets are fetched as text, uploads can be text, PDF or Word documents.
// The heavy document readers are only downloaded if somebody needs them

export const readFile = async url => {
    const response = await fetch(url)
    if (!response.ok) {
        throw new Error(`Could not load ${url} (${response.status})`)
    }
    return response.text()
}

const readPdf = async file => {
    const [pdfjs, { default: worker }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = worker
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
    const pages = []
    const locations = []
    let offset = 0
    for (let number = 1; number <= pdf.numPages; ++number) {
        const page = await pdf.getPage(number)
        const content = await page.getTextContent()
        let text = ''
        content.items.forEach((item, index) => {
            if (typeof item.str !== 'string') return
            const next = content.items[index + 1]
            text += item.str + (item.hasEOL ? '\n' : next?.str && !/\s$/.test(item.str) && !/^\s/.test(next.str) ? ' ' : '')
        })
        pages.push(text)
        locations.push({ page: number, start: offset, end: offset + text.length })
        offset += text.length + 2
    }
    return { text: pages.join('\n\n'), pages: locations }
}

const readWord = async file => {
    const { default: mammoth } = await import('mammoth/mammoth.browser.js')
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return result.value
}

export const ACCEPTED = '.txt,.md,.text,.pdf,.docx,text/plain,application/pdf'

// resolves with the text inside a file the user has given us
export const uploadFile = async (file, { withLocations = false } = {}) => {
    const name = file.name.toLowerCase()
    let text
    let pages = []
    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
        const pdf = await readPdf(file)
        text = pdf.text
        pages = pdf.pages
    } else if (name.endsWith('.docx')) {
        text = await readWord(file)
    } else if (name.endsWith('.doc')) {
        throw new Error('Old style .doc files are not supported. Save it as .docx, PDF or plain text.')
    } else if (/^text\//.test(file.type) || /\.(txt|md|text)$/.test(name) || !file.type) {
        text = await file.text()
    } else {
        throw new Error(`Cannot read ${file.name}. Try a text file, a PDF or a Word document.`)
    }
    if (!text.trim().length) {
        throw new Error(`No words were found in ${file.name}. Scanned documents need to be converted to text first.`)
    }
    return withLocations ? { text, source: { name: file.name, type: file.type, pages } } : text
}
