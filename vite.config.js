import { defineConfig } from 'vite'

const isolationHeaders = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless'
}

export default defineConfig({
    root: 'src',
    // relative paths so the build works from a github-pages sub folder
    base: './',
    cacheDir: '../node_modules/.vite',
    // enable SharedArrayBuffer locally for multithreaded WASM voices (Kokoro / Piper)
    server: {
        headers: isolationHeaders
    },
    preview: {
        headers: isolationHeaders
    },
    // the neural voices think in workers, which load their models in pieces
    worker: {
        format: 'es'
    },
    build: {
        outDir: '../dist',
        emptyOutDir: true
    },
    test: {
        include: ['../tests/**/*.test.js']
    }
})
