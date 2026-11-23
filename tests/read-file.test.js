import { expect, test, vi } from 'vitest'
import { uploadFile } from '../src/read-file'
import { analyse } from '../src/analyser'

vi.mock('pdfjs-dist', () => ({
    GlobalWorkerOptions: {},
    getDocument: () => ({ promise: Promise.resolve({ numPages: 2,
        getPage: async page => ({ getTextContent: async () => ({ items: page === 1
            ? [{ str: '1. You shall', hasEOL: false }, { str: 'indemnify the Company.', hasEOL: true }]
            : [{ str: '2. You retain ownership.', hasEOL: true }] }) })
    }) })
}))

test('PDF text fragments retain word boundaries and source-page locations', async () => {
    const file = { name: 'contract.pdf', type: 'application/pdf', arrayBuffer: async () => new ArrayBuffer(0) }
    const imported = await uploadFile(file, { withLocations: true })
    expect(imported.text).toContain('shall indemnify')
    expect(imported.source.pages).toHaveLength(2)
    expect(imported.text.slice(imported.source.pages[1].start, imported.source.pages[1].end)).toContain('2. You retain ownership.')
    const a = analyse(imported.text, { source: imported.source })
    expect(a.document.clauses.find(c => c.text.includes('indemnify')).pages).toEqual([1])
    expect(a.document.clauses.find(c => c.text.includes('retain')).pages).toEqual([2])
    expect(await uploadFile(file)).toBe(imported.text)
})
