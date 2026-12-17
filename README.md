# Teas&Seas
Teas and Seas is a tool that generates music from legal documents.

It reads a contract out loud, karaoke style, over music that follows what the words do to the person signing: bright when a term is on your side, uneasy when it is not, and doom when it is exploitative. At the end it delivers a verdict.

Pick one of the built in contracts, upload your own (text, PDF or Word), or paste the words in.

The tool is built using web technology and runs entirely in the browser.

Licensed under the Apache License, Version 2.0.


## Installation

```npm install```

The project `.npmrc` skips the unused ONNX Runtime Node CUDA download pulled in by Kokoro. This also applies to automatic `npm ci` installs on hosts such as Cloudflare Pages; speech inference uses WebGPU or WebAssembly in the browser.

## Running

```npm start``` then open the address it prints

```npm test``` runs the tests

```npm run build``` builds the site into `dist`

Pushing to `master` tests, builds and publishes the site to GitHub Pages (`.github/workflows/deploy.yml`)


## How it works

### 1. Reading
`src/text.js` splits the contract into sentences and then into phrases short enough to speak and show in one go. Phrases break where the direction changes, such as at "provided that".

### 2. Understanding
`src/contract-document.js` first builds a document-wide index of clauses, numbered sections, party aliases, definitions, list introductions and cross-references. `src/clause-rules.js` assesses each complete clause before `src/analyser.js` divides it into phrases for singing. Caps, purpose limits and exceptions therefore remain available when a long obligation spans several musical phrases. Common continuation sentences such as "This indemnity is capped..." are linked to their antecedent.

The interpreter extracts provisional facts: actor, beneficiary, obligation/permission/prohibition, conditions, monetary amounts, financial caps, purpose, duration and textual reciprocity. It handles common passive constructions and scoped negation, including denied refunds, rather than scoring emotional vocabulary alone. Routine payment duties and safety restrictions have low severity. Incoming licence permissions are distinguished from outgoing rights transfers.

Each phrase carries:

- **Valence** (-1 to +1): the assessed practical effect on the selected party.
- **Severity** (0 to 1): potential downside, with separate financial, rights, control, remedies and duration dimensions.
- **Confidence and issues**: adequacy of the recognised context. This is a heuristic, not a calibrated probability or legal finding. Missing references, unknown parties, complex precedence and cap exclusions can require more context.
- **Evidence**: exact source quotations and character offsets, plus clause numbers and PDF page locations when available. "Why this reading?" exposes the supporting text during playback.

"Whose side are we reading?" lets you select a known party role or defined name. The default remains the customer, tenant, artist or other signer. Unmapped choices are explicitly uncertain. Uncertain passages use suspended music rather than automatically becoming doom.

Verdicts average assessed legal effects rather than word counts or karaoke phrase counts. Neutral boilerplate does not dilute the result; serious supported risks remain flagged even when other clauses are beneficial. Related continuation sentences count as one effect. Ordinary obligations no longer turn a short document into an "Exploitative" verdict simply because they are its only scored term.

Monetary exposure recognises common GBP/USD/EUR amounts written as numbers or English number words. Fees are compared with a detected transaction value where available. The programmatic `analyse(text, { party, contractValue: { amount, currency }, source })` interface also accepts an explicit value. Without one, amount-based exposure is only a heuristic and that missing context is disclosed. Financial caps mitigate linked indemnities; exclusions from those caps require review.

The optional Claude review uses complete target clauses, relevant definitions, party aliases, neighbouring text and referenced provisions (`src/review-context.js`). It reviews all phrases in bounded requests, replacing the old 1,200-phrase cutoff. Oversized individual clauses fail explicitly, and omitted dependency context is disclosed and reduces confidence. Source text is treated as untrusted data. Every substantive decision requires a matching quote from the target or its linked context; duplicate/missing indices, unrelated evidence, malformed replies and out-of-range values are rejected locally.

All AI changes are staged until every batch succeeds. A failure leaves the original rule scores, musical word cues and verdict intact. Successful reviews update those together. The API key remains in the browser tab, and requests go directly to Anthropic. Exact quotes support inspection; validation cannot establish that an AI interpretation is legally correct.

The rule vocabulary remains in `src/lexicon.js`. This is a bounded interpreter, not a complete legal grammar: unusual drafting, OCR errors, complex schedules, implied references, multiple jurisdictions and practical bargaining context may still require human review. PDF locations refer to extracted text and page numbers, not PDF byte offsets. Word imports retain extracted paragraphs but cannot guarantee the original layout or numbering. No expert legal accuracy, enforceability or fairness benchmark is claimed.

Regression coverage is in `tests/context-analysis.test.js`, `tests/second-opinion.test.js` and `tests/read-file.test.js`, alongside the original analyser and musical tests. It covers controlled meaning changes, renamed parties, caps, reordered references, source spans, verdict stability, complete long-document AI coverage and transactional failure. Tests use synthetic clauses and project presets; the research datasets below are reference material, not a dataset used to train or validate this implementation.

Research references for the design and future expert evaluation:

- [ContractNLI — document-level entailment and evidence, including exceptions](https://stanfordnlp.github.io/contract-nli/).
- [CUAD — expert-annotated commercial contract clause extraction](https://www.atticusprojectai.org/cuad/).
- [CLAUDETTE — potentially unfair consumer terms](https://arxiv.org/abs/1805.01217).
- [CMA unfair contract terms guidance](https://www.gov.uk/government/publications/unfair-contract-terms-cma37), as a UK consumer-context reference, not a universal scoring rule.
- [Anthropic structured-output schema limitations](https://platform.claude.com/docs/en/build-with-claude/structured-outputs). Numeric ranges and evidence constraints are checked locally, since the wire schema does not enforce those constraints.

### 3. Composing
`src/composer.js` turns the mood of each phrase into bars of music:

| Contract | Music |
|---|---|
| Valence | Mode, from darkest to brightest: Locrian, Phrygian, Aeolian, Dorian, Mixolydian, Ionian, Lydian |
| Severity | Tempo, drum pattern, distortion, reverb and a closing filter |
| Emotion | Valence and severity together make one of seven emotions, each with its own key, chord colour, chord sequence, voice-leading, arpeggio, bassline and band timbre (see below) |
| Doom | Paired bass drum and low tom strikes at 60 bpm, a sub drone with a tritone undertow, a cluster chord and a tolling bell |
| "Provided that..." | A chord borrowed from the minor, the flattened sixth, with a suspension that sinks onto its third |
| Who benefits | *You* are a high bell-like voice, *they* are low brass. Whoever is winning carries the tune, with duet harmonies on accented words and a contextual countermelody answering in the rests |
| The words | The melody: syllables and charge set the rhythm, good words leap in thirds, fourths and fifths with gap-fill recovery, bad words sigh downward in *pianto* steps, and phrase endings resolve with authentic, half or Phrygian cadences |
| Structure & memory | Four-bar sections cycle through statement, development, contrast and return, evolving interior bars with a Markov-genetic motif search and a rule-150 cellular automaton while recalling and inverting motifs from earlier clauses when the contract changes heart |
| The verdict | The ending: back home to D for a full cadence with a suspension on the five, a suspended chord left hanging, or a tritone, sinking *Dies Irae* brass and three tolls of the bell |

| Emotion | Key | Chords & voice-leading | Arpeggio & bass | Sound |
|---|---|---|---|---|
| Celebrating | Up a tone, the lift at the end of a pop song | Ninths, I V vi IV with cadential V7sus4 turnarounds | Sixteenths cresting an octave up, octave-bouncing walking bass | Wide strings, bright pluck, radiant FM chime |
| Happy | Home | Added ninths, I vi IV V / I vi ii V | Broken-chord eighths with turns, walking bass | Warm pad, nylon pluck, electric keys |
| Calm | Stays where it is | Sevenths, plagal | One falling note a beat, breathing root-fifth bass | Breathy air, glass, soft flute |
| Uncertain | The dominant | Suspended 4–2 wavering that never touches the key note | Halting off-beat pulses, hesitant fifth-leaning bass | Reedy organ, woody reed |
| Sad | The relative minor | Minor sevenths, i VI III VII with weeping 4–3 *pianto* appoggiaturas | A falling sigh, descending lament bass | Slow strings, muted harp, lyrical lead |
| Frustrated | Down a major third | Flattened fifths | Nagging sixteenths with 3-against-4 accents over a thrusting pedal bass | Buzzing square, clav, acid bass |
| Doom | A tritone from home | Clusters over a drone | None, the bell and sub-tritone undertow instead | A vast detuned choir, monolithic low brass |

The key only changes when the feeling changes between bright and troubled, or lifts into celebration. Calm passes on whatever key it finds, so shades of the same feeling do not keep shifting the ground. A new key starts on its own key note. Chords are voiced around a centre note so that each moves to the next by step rather than in parallel, and the bass walks into the next chord from a semitone below when things are bright. Section form (`musicForm`), contextual countermelodies that leave room around lead attacks (`complementaryNotes`), Markov-guided evolutionary motif development (`developMotif`), rule-150 cellular-automaton rhythm grids (`nextMusicCells`), transposition-invariant motif memory (`motifShape`, `motifSimilarity`, `restateMotif`) and the key, chord and timbre rules are adapted from the generative music documentation of [Inclusive City](https://github.com/designerzen/inclusive-city). They are choices made for this song, not universal rules about how keys feel. Instrument sounds are in `src/timbres.js`, and the MIDI file changes instrument with them.

The first violins rise over descending cellos for favourable clauses. Sad phrases reverse that motion over a slowing drum figure. Uncertainty introduces a trembling viola answer, and doom brings the tremolo forward over low cellos. The inner strings take notes from the synth pad, including suspensions that resolve halfway through a bar. Quieter passages leave space for piano and cello. The MIDI file includes separate parts for first violins, sustained strings, tremolo, short bows, cello and choir.

The [percussion score](src/percussion.js) uses four-bar patterns. A dot is a rest and each digit gives the strength of a stroke. The second four bars exchange upper parts and leave a gap where the first four had a fill. Important words can interrupt a pickup or cue a hand-drum answer. A qualification such as “provided that” breaks the pulse until the harmony resolves.

| Mood | Listen for |
| --- | --- |
| Calm | Quiet hand drums, wood and shakers with space around the piano |
| Happy | A lilting offbeat, congas and a rim backbeat |
| Celebrating | A two-bar clave, answering hands, tambourine and rolling toms |
| Uncertain | A wooden ticking sound that skips a beat and tries to catch up |
| Sad | A late second footfall and a fading echo |
| Frustrated | Bass drum accents grouped 5 + 5 + 6 against four beats, with early snare hits |
| Doom | A pair of low impacts, a ringing gong and a long wait |

The [percussion player](src/drum-kit.js) shares a 622 KB mono FLAC bank between live playback and exports. [The sample index](src/assets/percussion.json) lists original takes from [VSCO 1 Percussion](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/VSCO%201%20Percussion) and [VSCO 2 timpani](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Percussion/Timpani) in the [CC0 community library](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE). The recordings were trimmed, levelled, faded and resampled to 32 kHz. Repeated hits alternate takes where available. MIDI uses General MIDI percussion on channel 10 and a separate pitched timpani part.

Live playback and media exports share [a local string bank](src/assets/strings.flac) (1.8 MB) and [the bow envelopes and tuning](src/strings.js). The bank contains 28 excerpts from [Versilian Studios Chamber Orchestra 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Strings) ([CC0](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE)). The cello, viola and violin sustains, viola tremolos and violin spiccato were trimmed, levelled and converted to mono at 24 kHz. Sustains loop with a crossfade. The app uses synthesised strings if loading or decoding fails. The piano is synthesised locally.

`src/audio.js` plays it live with [Tone.js](https://tonejs.github.io/), a beat at a time so that the music can turn as soon as the words do. `src/midi.js` writes the same notes to a MIDI file.

### 4. Performing
`src/visuals.js` lights the words up, colours the room to match the mood and draws the map of the whole contract, which is also the seek bar.

The narrator is chosen with the radio buttons in the menu. Chimera is selected to begin with, and the browser's own voices (the original narrator) share one button with a menu of their own. There are three kinds:

| Kind | Voices | What happens |
|---|---|---|
| Sings the tune | Chimera (a physical model of a throat), SAM (the talking computer of 1982), eSpeak | Every word is rendered on its note of the melody and squeezed or stretched to fill that note, so the words land on the beat. The best words get a harmony above and the worst a shadow below |
| Speaks in key | Kokoro, Piper | The phrase is spoken naturally, starting on a beat, with each word nudged to the nearest note of the home chord |
| Just speaks | Whatever the browser has | The browser plays these itself, so the band cannot hear them and follows along instead |

The first two kinds share the band's reverb and pick up some distortion as the terms get worse. Sung voices add a low harmony on trigger words. Each narrator has two characters, one for terms that favour you and one for terms that favour them.

`src/voices` holds the voices, which all run in workers so that they never make the band miss a beat. `src/singer.js` turns a voice and a phrase into a performance, using `src/pitch.js` to hear what note a voice is on. `src/speech.js` drives the browser's own voices.

Things to know about the voices:

- Kokoro (about 330MB with a graphics card, 90MB without) and Piper (about 120MB) download their models from Hugging Face the first time they are chosen. Without WebGPU, Kokoro takes several times longer to say a phrase than the phrase lasts, so the band vamps in between.
- The natural voices do not say where each word is, so the karaoke timing for them is an estimate lined up with the pauses.
- Chimera is [chimera-vocal-synth](https://github.com/jamesondh/chimera-vocal-synth) by jamesondh (MIT). Its Rust engine is built to a 1.4MB WebAssembly module in `src/assets/chimera.wasm`, with the CMU Pronouncing Dictionary beside it (both licences are in `src/assets`). Rebuild the module with `cargo build -p chimera-wasm --release --target wasm32-unknown-unknown` in a checkout of that repository. Words are sung offline, one at a time, so a long contract takes a moment to prepare ahead of the band.
- eSpeak is licensed under the GPL, and SAM is reverse engineered abandonware with no licence at all. Take both into account before distributing a build.

Space pauses, the arrow keys skip between phrases and escape goes back to the list.


## Adding a contract

Drop a text file into `src/presets` and describe it in `src/presets/index.js`. Link straight to one with `?contract=its-id`. Include a `source` URL and `sourceLabel` for real examples; the list displays a separate source link.

### Famous small print

The following presets are short, original paraphrases for musical playback, rather than complete contracts or verbatim excerpts. Historical pranks and experiments are labelled in both the list and the text. Sources were checked on 23 November 2026; live source pages may change after that date.

| Preset | Source |
|---|---|
| [Apple: no nuclear weapons](src/presets/apple-weapons.txt) | [Apple Media Services / standard application licence](https://www.apple.com/legal/internet-services/itunes/us/terms.html) |
| [Amazon: zombie apocalypse](src/presets/aws-zombies.txt) | [AWS terms, 31 March 2022, §42.10 (archived PDF)](https://assets.applytosupply.digitalmarketplace.service.gov.uk/g-cloud-13/documents/92220/734351886925613-terms-and-conditions-2022-04-29-2305.pdf) |
| [Van Halen: no brown M&Ms](src/presets/van-halen-rider.txt) | [1982 rider scans, The Smoking Gun](https://www.thesmokinggun.com/backstage/hall-fame/van-halen-82) |
| [Gamestation: your immortal soul](src/presets/gamestation-soul.txt) | [Retailer's 1 April 2010 campaign announcement](https://www.webwire.com/ViewPressRel.asp?aId=114956) |
| [Purple WiFi: 1,000 hours of service](src/presets/purple-wifi.txt) | [Provider's 13 July 2017 experiment announcement](https://www.prnewswire.co.uk/news-releases/purple-22000-sign-up-to-clean-loos-in-return-for-free-wifi-634220293.html) |
| [Steam: licensed, not owned](src/presets/steam-licence.txt) | [Steam Subscriber Agreement, §§1.C and 2.A](https://store.steampowered.com/subscriber_agreement/) |
| [MIT: do almost anything](src/presets/mit-licence.txt) | [MIT licence, Open Source Initiative](https://opensource.org/license/mit) |
| [Creative Commons: share alike](src/presets/creative-commons-sharealike.txt) | [CC BY-SA 4.0 official deed and linked legal code](https://creativecommons.org/licenses/by-sa/4.0/) |



## Documentation and references

These are the project documents, implementation references and sources discussed while developing Teas&Seas. Inclusive City's research notes distinguish published evidence from project-specific compositional choices; the emotion mappings here are artistic choices, and no listening study has established their effectiveness. Research citations below reproduce the metadata recorded in that repository.

### Teas&Seas documentation and implementation

- [Source repository](https://github.com/designerzen/TeasAndSeas), [package versions and scripts](package.json), [Apache 2.0 licence](LICENSE) and [build/deployment workflow](.github/workflows/deploy.yml).
- Reading and interpretation: [text segmentation](src/text.js), [clause analysis](src/analyser.js), [document structure](src/contract-document.js), [contextual rules](src/clause-rules.js), [AI context and validation](src/review-context.js), [legal vocabulary](src/lexicon.js) and [Claude second opinion](src/second-opinion.js).
- Music: [composition, harmony, form and motif memory](src/composer.js), [emotion-specific timbres](src/timbres.js), [cinematic orchestration](src/orchestra.js), [local piano synthesis](src/piano.js), [audio rendering](src/audio.js), [MIDI export](src/midi.js), [singing](src/singer.js) and [pitch analysis](src/pitch.js).
- Performance: [voice implementations](src/voices), [browser speech](src/speech.js) and [karaoke/visual presentation](src/visuals.js).
- [Example contracts and their catalogue](src/presets) and [regression tests](tests).

### Inclusive City music documentation and source adaptations

- [Generative music research, implementation mapping, evaluation limits and bibliography](https://github.com/designerzen/inclusive-city/blob/main/docs/generative-music-research.md).
- [Musical development: Markov chains, evolutionary search, rule-150 automata, modulation and bounded variation](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/MusicDevelopment.md).
- [Audio architecture, timbres, mixing, scheduling and MIDI](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/README.md).
- [Magenta integration, model provenance and procedural fallback](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/MAGENTA.md). Magenta is an Inclusive City reference, not a Teas&Seas dependency.
- [Research and evaluation, including sonification and musical identity](https://github.com/designerzen/inclusive-city/blob/main/docs/research-and-evaluation.md).
- Implementation references: [robot harmony](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/robotHarmony.ts), [event-driven keys](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/cityMusicKeys.ts), [timbres](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/timbres.ts), [musical development](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/MusicDevelopment.ts), [form](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/MusicForm.ts), [motif memory](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/MusicMemory.ts) and [journey composition](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/JourneyMusicComposer.ts).

### Music research and complete bibliographies

- Modrzejewski, M.; Kurkowska, J.; Herremans, D. (2026). *A Tutorial on Generative Models for Music Audio: From Text-to-Music to Live Performance*. [arXiv:2610.38252v1](https://arxiv.org/abs/2610.38252v1).
- Li, S. et al. (2026). *MusicLayout: Explicit Structural Planning for Controllable Text-to-Music Generation*. [arXiv:2608.09035v2](https://arxiv.org/abs/2608.09035v2).
- Wang, X.; Wang, H.; Cai, W. (2025; revised 2026). *MusicWeaver: Programmable Long-Form Music Generation with Provably Local Editing*. [arXiv:2509.21714v3](https://arxiv.org/abs/2509.21714v3).
- Parker, J. D. et al. (2024). *StemGen: A music generation model that listens*. ICASSP 2024. [Paper](https://arxiv.org/abs/2312.08723v2) · [project and audio](https://julian-parker.github.io/stemgen/).
- Edwards, D.; Maezawa, A.; Dixon, S. (2026). *Learning Jazz Pianist Style with Cross-Attention Conditioning*. [Paper](https://arxiv.org/abs/2610.02918) · [project](https://almostimplemented.github.io/jazz-pianist-style/).
- Anstis, T. (2026). *The Creative Memory Engine: Realization-Oriented AI for Independent Musicians*. ISMIR 2026 Late-Breaking Demo extended abstract. [Programme](https://ismir2026program.ismir.net/lbd_633.html) · [archived PDF](https://github.com/designerzen/inclusive-city/blob/main/docs/references/anstis2026creative-memory-engine.pdf).
- Grond, F.; Berger, J. *Parameter Mapping Sonification*. [The Sonification Handbook, chapter 15](https://sonification.de/handbook/chapters/chapter15/).
- [Complete tutorial BibTeX database (390 records)](https://github.com/designerzen/inclusive-city/blob/main/docs/references/generative-music-tutorial.bib) and [creative-memory bibliography](https://github.com/designerzen/inclusive-city/blob/main/docs/references/realization-oriented-ai.bib). These retain the wider source bibliographies; inclusion does not imply every paper was independently reviewed or implemented here.
- Magenta primary documentation: [music API](https://github.com/magenta/magenta-js/blob/master/music/README.md), [checkpoints](https://github.com/magenta/magenta-js/blob/master/music/checkpoints/README.md), [MusicRNN implementation](https://github.com/magenta/magenta-js/blob/master/music/src/music_rnn/model.ts) and [Magenta RealTime](https://magenta.tensorflow.org/mrt2).

### Browser, voice and tooling references

- [Tone.js](https://tonejs.github.io/), [Web Audio best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices), [Web Audio compressor specification](https://webaudio.github.io/web-audio-api/#DynamicsCompressorNode) and [Web MIDI timestamp semantics](https://developer.mozilla.org/en-US/docs/Web/API/MIDIOutput/send).
- Speech libraries: [SAM / sam-js](https://github.com/discordier/sam), [meSpeak](https://www.masswerk.at/mespeak/), [Kokoro.js](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) and [vits-web / Piper](https://github.com/diffusionstudio/vits-web). See the voice licensing and model-download notes above.
- Document import and analysis: [PDF.js](https://mozilla.github.io/pdf.js/), [Mammoth](https://github.com/mwilliamson/mammoth.js) and [Sentiment](https://github.com/thisandagain/sentiment).
- [Anthropic JavaScript SDK](https://github.com/anthropics/anthropic-sdk-typescript), [Transformers.js](https://huggingface.co/docs/transformers.js/) and [ONNX Runtime Node installation options](https://onnxruntime.ai/docs/get-started/with-javascript/node.html). The project `.npmrc` skips the Node CUDA binary download with `onnxruntime-node-install-cuda=skip`.
- [Vite](https://vite.dev/guide/), [Vitest](https://vitest.dev/guide/), [Sass](https://sass-lang.com/documentation/), [Work Sans](https://fonts.google.com/specimen/Work+Sans) and [Jonathan Snook's accessible visually-hidden content technique](https://snook.ca/archives/html_and_css/hiding-content-for-accessibility).

### Complete Inclusive City documentation index

The following index covers the Markdown documentation and bibliography files present in the sibling Inclusive City checkout when this reference section was assembled. Each document retains its own subject-specific references, including material beyond the music adaptation.

<details>
<summary>All Inclusive City documentation and bibliography files</summary>

- [AGENTS.md](https://github.com/designerzen/inclusive-city/blob/main/AGENTS.md)
- [brief.md](https://github.com/designerzen/inclusive-city/blob/main/brief.md)
- [docs/accessibility-barriers.md](https://github.com/designerzen/inclusive-city/blob/main/docs/accessibility-barriers.md)
- [docs/body-structure-rules.md](https://github.com/designerzen/inclusive-city/blob/main/docs/body-structure-rules.md)
- [docs/card-material-model.md](https://github.com/designerzen/inclusive-city/blob/main/docs/card-material-model.md)
- [docs/city-conversation.md](https://github.com/designerzen/inclusive-city/blob/main/docs/city-conversation.md)
- [docs/city-interactions.md](https://github.com/designerzen/inclusive-city/blob/main/docs/city-interactions.md)
- [docs/city-prototype.md](https://github.com/designerzen/inclusive-city/blob/main/docs/city-prototype.md)
- [docs/city-resizing.md](https://github.com/designerzen/inclusive-city/blob/main/docs/city-resizing.md)
- [docs/creative-buildings.md](https://github.com/designerzen/inclusive-city/blob/main/docs/creative-buildings.md)
- [docs/experience-design.md](https://github.com/designerzen/inclusive-city/blob/main/docs/experience-design.md)
- [docs/generative-music-research.md](https://github.com/designerzen/inclusive-city/blob/main/docs/generative-music-research.md)
- [docs/microcontrollers.md](https://github.com/designerzen/inclusive-city/blob/main/docs/microcontrollers.md)
- [docs/neudecide-assessment.md](https://github.com/designerzen/inclusive-city/blob/main/docs/neudecide-assessment.md)
- [docs/neudecide-integration.md](https://github.com/designerzen/inclusive-city/blob/main/docs/neudecide-integration.md)
- [docs/origami-design-review.md](https://github.com/designerzen/inclusive-city/blob/main/docs/origami-design-review.md)
- [docs/performance.md](https://github.com/designerzen/inclusive-city/blob/main/docs/performance.md)
- [docs/physical-robot-communication-proposal.md](https://github.com/designerzen/inclusive-city/blob/main/docs/physical-robot-communication-proposal.md)
- [docs/physical-robot-protocol.md](https://github.com/designerzen/inclusive-city/blob/main/docs/physical-robot-protocol.md)
- [docs/procedural-city.md](https://github.com/designerzen/inclusive-city/blob/main/docs/procedural-city.md)
- [docs/references/generative-music-tutorial.bib](https://github.com/designerzen/inclusive-city/blob/main/docs/references/generative-music-tutorial.bib)
- [docs/references/realization-oriented-ai.bib](https://github.com/designerzen/inclusive-city/blob/main/docs/references/realization-oriented-ai.bib)
- [docs/research-and-evaluation.md](https://github.com/designerzen/inclusive-city/blob/main/docs/research-and-evaluation.md)
- [docs/robot-body-designer.md](https://github.com/designerzen/inclusive-city/blob/main/docs/robot-body-designer.md)
- [docs/robot-presets.md](https://github.com/designerzen/inclusive-city/blob/main/docs/robot-presets.md)
- [docs/robot-projection.md](https://github.com/designerzen/inclusive-city/blob/main/docs/robot-projection.md)
- [docs/robot-state-and-metrics.md](https://github.com/designerzen/inclusive-city/blob/main/docs/robot-state-and-metrics.md)
- [docs/robot-traffic-lights.md](https://github.com/designerzen/inclusive-city/blob/main/docs/robot-traffic-lights.md)
- [docs/shell-qr-identification.md](https://github.com/designerzen/inclusive-city/blob/main/docs/shell-qr-identification.md)
- [docs/technical-specification.md](https://github.com/designerzen/inclusive-city/blob/main/docs/technical-specification.md)
- [docs/typography.md](https://github.com/designerzen/inclusive-city/blob/main/docs/typography.md)
- [docs/voice-guidance-plan.md](https://github.com/designerzen/inclusive-city/blob/main/docs/voice-guidance-plan.md)
- [planning/aaccessibility.md](https://github.com/designerzen/inclusive-city/blob/main/planning/aaccessibility.md)
- [planning/engagement.md](https://github.com/designerzen/inclusive-city/blob/main/planning/engagement.md)
- [planning/idea.md](https://github.com/designerzen/inclusive-city/blob/main/planning/idea.md)
- [planning/ideas/gosia.md](https://github.com/designerzen/inclusive-city/blob/main/planning/ideas/gosia.md)
- [planning/ideas/kate.md](https://github.com/designerzen/inclusive-city/blob/main/planning/ideas/kate.md)
- [planning/ideas/nic.md](https://github.com/designerzen/inclusive-city/blob/main/planning/ideas/nic.md)
- [planning/ideas/zen.md](https://github.com/designerzen/inclusive-city/blob/main/planning/ideas/zen.md)
- [README.md](https://github.com/designerzen/inclusive-city/blob/main/README.md)
- [source/hardware/arduino/arduino-city-face/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/hardware/arduino/arduino-city-face/README.md)
- [source/hardware/microbit/city-face/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/hardware/microbit/city-face/README.md)
- [source/hardware/microbit/robot-comms/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/hardware/microbit/robot-comms/README.md)
- [source/hardware/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/hardware/README.md)
- [source/public/assets/audio/intro/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/public/assets/audio/intro/README.md)
- [source/public/neudecide/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/public/neudecide/README.md)
- [source/src/art/MusicDevelopment.md](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/MusicDevelopment.md)
- [source/src/art/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/src/art/README.md)
- [source/src/audio/MAGENTA.md](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/MAGENTA.md)
- [source/src/audio/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/src/audio/README.md)
- [source/src/data/README.md](https://github.com/designerzen/inclusive-city/blob/main/source/src/data/README.md)

</details>


## Disclaimer

This is a musical instrument, not a lawyer. Nothing it plays is legal advice.
