# YAADEIN Member 1 final verification

13 December 2026 · Local workspace · Chrome on http://localhost:5317 · Bun 1.4.5

**Result — The local capture, review, recovery and story integration checks passed. Live recognition was imperfect.** The configured speech model produced usable results in all five target languages on at least one fixture each. The short Tamil fixture was misidentified, and longer Tamil and Kannada transcripts contained errors. This is not a certification of transcription accuracy. Repository lint remains open.

## Changes in this task

| File | Responsibility |
| --- | --- |
| `src/routes/record.tsx` | Preserved the existing Record, Pause, Finish and Continue controls. Added Tamil and Telugu preferences, separated hints from detection, requested a 48 kb/s recording bitrate and decoupled the upload limit from the per-request limit. |
| `src/routes/processing.tsx` | Runs transcription after saving, protects against stale results, handles retry and incomplete text, displays safe notices and keeps review corrections associated with the recording. |
| `src/lib/story-language.ts` | Canonical language names, regional code aliases, script evidence, mixed and uncertain language handling. |
| `src/lib/storybook-store.tsx` | Shared Auto Detect default and optional preference on the draft type. |
| `src/lib/media-db.ts` | Optional draft preference and attempt identifier. No IndexedDB migration. |
| `src/lib/transcript-review.ts` | Explicit retry of interrupted requests without automatic resubmission. |
| `src/lib/gemini-types.ts` | Speech error categories and defaults for missing optional transcript metadata. |
| `src/lib/gemini.functions.ts` | Optional speech language hint. |
| `src/lib/gemini.server.ts` | Speech instructions, structured transcription, provider errors and larger output allowance for long speech. |
| `src/lib/speech-to-text.server.ts` | Retains language metadata and categorizes errors from the existing compatible STT service. |
| `src/lib/speech-response.ts` | New speech prompt, parsing, validation and error mapping. |
| `src/lib/recording-transcription.ts` | New bounded audio preparation, sequential requests, overlap handling and partial recovery. |
| `src/test/recording-flow.test.tsx` | New default capture, gap, save-order and duration tests. |
| `src/test/recording-transcription.test.ts` | New language, noise instructions, failure, duration, chunking and story handoff tests. |

## Audit and fixes

- **Detection.** The old request asked for text only. Even a successful 4.743-second English baseline returned “Original speech” in Auto Detect because the server copied the hint. Gemini now identifies the spoken language and transcribes it in one request. A selected preference is advisory. English is never assumed from Latin script. Existing script evidence can correct conflicting labels. Unknown labels preserve usable speech as “Original speech”. Review and story creation use the normalized language.
- **Original recording.** MediaRecorder selects the first supported recording format, preferring WebM/Opus. Its 250 ms data events are parts of one recording. Continue awaits IndexedDB persistence before navigating to processing. Server-side container checks inspect bytes. No speech failure deletes the draft. The saved original is used for playback, including after approval. The automatic save point remains Continue, so closing the tab before saving can lose an in-progress recording.
- **Gaps and noise.** No silence-based stop was added. The capture clock excludes explicit Pause time only. Speech instructions prioritize the primary speaker, names, regional vocabulary and soft voices. They exclude background sounds, translation and invented words. Unintelligible passages can be marked [unclear]. There is no added destructive filtering or gain adjustment.
- **Limits.** The old 12 MiB single-request limit was also rejecting larger files before storage. The app retains that conservative per-request limit, leaving room for Base64 and JSON under the [Gemini inline request guidance](https://ai.google.dev/gemini-api/docs/audio). Automatic processing supports up to 1,800 seconds and 128 MiB locally. Larger uploads are rejected with a size notice. A microphone recording outside automatic limits can still be saved locally subject to browser storage and reviewed manually.
- **Long speech.** An in-budget recording is sent whole. A larger recording is decoded in the browser into a temporary mono 16 kHz PCM copy. If that copy fits, it is sent whole. Otherwise, requests run one at a time with five-minute target windows. A quiet gap near the end is preferred. Hard cuts share one second of audio, and matching word sequences are removed only at overlapping seams. Digital silence is skipped. The result is one ordered transcript, one approval and one story. The source Blob and total duration remain unchanged.
- **Recovery.** The configured Gemini model is tried first. The existing optional compatible STT service is used when configured after a definite failure. It was not configured locally and was exercised with mocks. Ambiguous network failures and timeouts are not automatically sent to another provider. Explicit temporary 503 responses retain bounded retries. A quota rejection does not trigger automatic retries. A user can retry, type the transcript, or save the original alone. Failed attempts now settle instead of leaving an unrecoverable started state. A user-initiated retry gets a new attempt identifier. Late replies cannot overwrite manual input or a newer attempt.
- **Validation.** Empty, malformed, non-speech-only and explicitly truncated responses are rejected. Missing translation, summary, timestamps or confidence do not discard usable text. No synthetic confidence score is assigned. An incomplete multi-request transcript is presented for manual completion rather than approved automatically. The existing 20,000-character story input limit remains. The editable recovery text is capped there. A provider can still omit words without flagging truncation.
- **Duration.** The reported 0:00 defect did not reproduce. Existing finite media metadata, WebM seek, Web Audio decode and elapsed-time fallback were retained. Tests covered valid metadata, Infinity, NaN, zero and empty input. No player or fractional-seek changes were made.

## Live speech checks

The local process used `gemini-3.1-flash-lite` with the configured 30-second generation timeout. Live inputs were fictional eSpeak NG WAVs and Chrome's synthetic microphone, never personal recordings. HTTP 200 indicates a returned result, not perfect wording. The five-sentence English reference was “When I was eight years old, we moved to the city. My grandmother came with us. We lived near a school. We walked to the market. Every evening we watched the sunset.”

| Input | Duration | Speech result | Detected language and transcript evidence |
| --- | ---: | --- | --- |
| English | 4.743 s | 200 · PASS | English. “When I was eight years old, my grandmother told me stories every evening.” |
| Hindi | 4.424 s | 200 · PASS for identification | Hindi. “Jab main chhota tha, meri dadi mujhe har shaam kahani sunati thi.” Returned in Latin script. |
| Kannada | 3.655 s | 200 · PARTIAL | Kannada. “ಲಲಿತಾಜಿ ಪ್ರಪಂಚದಿನದಂದು ಕಥೆ ಹೇಳುತ್ತಿದ್ದರು”. The opening differed from the fixture. |
| Kannada, longer | 12.462 s | 200 · PARTIAL | Kannada. “Namaskara. Nanna hesaru Ravi. Nanu Karnataka da Mysurinali huttide. Nanna ajji nanage pratidina kathe heluttiddaru. Navu dhyana vanakke hodevu.” Romanized with a final phrase error. |
| Tamil | 2.776 s | 200 · FAIL | Misidentified as Kannada. “ಏನ್ ಪಾಪ ನೀನು ನಮಗೇನೋ ಕುಕ್ಕದೈ ಸೋನಾರ್”. |
| Tamil, longer | 11.450 s | 200 · PARTIAL | Tamil. “வணக்கம் என் பெயர் மீனா நான் தமிழ்நாட்டில் சென்னையில் பிறந்து வளர்ந்தேன் என் பாட்டி எனக்கு தினமும் ஒரு கதை சொல்வார் நான் கதைகள் கேட்க மிகவும் விரும்புவேன்”. The ending changed the beach visit to enjoying stories. |
| Telugu | 3.533 s | 200 · PASS for identification | Telugu. “మా అమ్మమ్మ నాకు ప్రతిరోజు కథ చెప్పేది”. |
| Natural gaps | 42.119 s | 200 · PASS | English. All five sentences in order, no additional words in 2, 5, 10 and 15 second pauses. |
| Reduced speech level, 110 Hz hum and random hiss | 30 s | 200 · PASS | English. All five reference sentences. |
| Sparse speech | 120 s and 300 s | 200 · PASS each | English. Complete five-sentence reference in order at both lengths. |
| Chrome WebM | 46.64 s | 200 · PASS | English. All five sentences across the pauses. |
| Large WAV in Chrome | 600 s | PASS | English. Sequential processing returned the full five-sentence reference. One story retained 600 seconds and all 19,200,044 original bytes by size. |

## Local Chrome and persistence

- **PASS — Record to playback.** Isolated Chrome with a file-backed test microphone remained in recording mode through all pauses. Finish displayed 0:46. The saved 160,944-byte WebM appeared in IndexedDB before review with Auto Detect. The automatic response persisted English. Editing the opening to “We moved to the city.” retained the original transcript. Reload retained the edit. Approval produced one five-page story with the edited text, English, original byte count and duration. The Bookshelf, Grandma’s Childhood collection and constellation all resolved to the same story. The recording played after navigation.
- **PASS — Error and recovery.** A 30-second, 960,044-byte WAV survived blocked transcription requests, reload and explicit retry. Manual entry, review and approval produced one five-page story with the same audio size. A separate 25.05-second microphone recording displayed 0:25, survived reload, played and saved as a four-page audio-only book with 87,357 bytes. Simulated permission denial, absent microphone, unsupported MediaRecorder, empty upload and invalid audio all displayed errors.
- **PASS — Member 2 compatibility.** The existing 4–12 limits, story planner, illustration path, player, Bookshelf, collection rules and map were preserved. The configured story-planning model returned HTTP 404, independently of speech. The tested books completed via the existing local planner and placeholder path. No successful live story planning or painting is claimed here. Automated coverage retains variable scenes and legacy two-page playback.

## Automated checks

| Command | Result | Details |
| --- | --- | --- |
| `bun run test` | PASS | Exit 0. 165 passed, 0 failed and 3 skipped out of 168 in 16.52 seconds. 20 files passed and one skipped. |
| `bunx tsc --noEmit` | PASS | Exit 0. No type errors. |
| `bun run build` | PASS | Exit 0. Local Vite and Nitro build only. |
| `git diff --check` | PASS | Exit 0. |
| `bun run lint` | FAIL | Exit 1. 13,779 errors and 8 warnings. |

The skipped tests are the opt-in live Gemini diagnostics. Separate live calls and Chrome sessions are reported above. Controlled tests covered the five languages and unknown input, HTTP 400/401/403/404/429/500/503, network loss, timeout, incomplete output, optional fields, secondary STT, capture timing, sequential chunks and overlap cleanup. A deliberately failed second chunk returned the earlier words for manual correction. The test suite also exercised manual takeover, out-of-range duration and the unchanged story regressions.

Of the lint errors, 13,637 were carriage-return deletions and 141 were other Prettier diagnostics. The single non-format error is the existing `no-misleading-character-class` issue in the paper-boat evidence regex in `src/lib/storyboard-planning.ts`, also present in HEAD. There were no new non-format lint errors. No global formatting or rule suppression was applied.

## Remaining limits and local safety

The synthetic voice checks do not establish real elderly-speaker accuracy or immunity to household noise. Very short speech, code switching and transliteration still require review. The longer fixtures contain spaced sentences, not continuous 30-minute speech. Web Audio decoding depends on browser codec support and available memory. Overlap matching is lexical and can miss paraphrases or merge a genuine repeated word. Very long output, timeouts and quota limits can still require manual entry. The original observation had no associated provider trace, so it cannot be attributed to one specific upstream error.

No production URL, Render configuration, environment secrets, Git history, generated source or Member 2 implementation was manually modified. Existing uncommitted files were preserved. Temporary test tooling and synthetic audio were kept outside the repository. Nothing was committed, pushed or deployed.

