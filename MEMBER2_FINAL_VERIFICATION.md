# YAADEIN Member 2 final verification

13 December 2026 | Local workspace | Bun 1.4.5 | Chrome at 375 x 812

**Verdict — Local feature checks passed after two fixes. Live planning is partially blocked, Gemini image generation is quota-blocked, and repository lint fails.** The configured planner still returns HTTP 404. No configuration was changed.

## Feature results

| Feature | Result | Evidence |
| --- | --- | --- |
| Dynamic scene counts | PASS | Three independent approved transcripts yielded 2, 5 and 10 local pages. The full ordered text matched in every case. |
| Limits and ordering | PASS | Inputs of 1, 2, 5, 10, 12, 13 and 60 sentences yielded 2, 2, 5, 10, 12, 12 and 12 pages. Even the 60-sentence case retained all text in order. |
| Structured validation and recovery | PASS | Injected malformed JSON, an empty object and a 13-scene plan into the real server parser and completion path. Each preserved the five ordered fallback pages and original audio. Both Zod validators reject counts outside 2–12. |
| Variable illustrations | PASS locally | Six browser runs used the real queue and IndexedDB with synthetic image responses. Indexes were contiguous and ordered. Peak concurrent requests per story was one. |
| Story player | PASS | All six sizes passed browser navigation, playback and replay after the seek fix. See the matrix below. |
| Automatic Bookshelf insertion | PASS | Clicked Approve and Open Storybook on a prepared manual draft. The saved five-page book appeared automatically after navigation. Its details link resolved to the new recording-based ID. |
| Search, favorites, deletion | PASS | Searched for Local memory 8, marked it favorite, reloaded, removed the favorite, reloaded and verified the change. Confirmed deletion and disappearance after reload. |
| Classification and multi-membership | PASS | The four cases below matched the expected membership in two independent Explorer loads. No duplicate case cards were found. The recipe opened its own two-page player. |
| Automatic constellation insertion | PASS | The newly approved book appeared without a manual step. Listen opened the correct five-page player. |
| Persistence and deletion | PASS | Reload retained the personal nodes. Deleting the eight-page book removed its node while the five-page node remained. |
| Positioning | PASS | 35 personal stories occupied three rings around six sample nodes. All 41 coordinates were distinct and the ordered labels and positions matched on reload. The automated test also checked 80 personal stories in reverse input order. |
| Wheel and button zoom | PASS | Both buttons changed scale. Repeated clicks stopped at 0.398374 and 3 in the 41-node view. Wheel zoom changed the transform. A node still opened after zoom. |
| Pan | PASS | Background drag changed the translation without opening a preview. Clicking the node after dragging opened the intended player. |
| Reset and fit | PASS | Reset restored the exact initial centered fit transform. Fit is part of Reset view. |
| Backward compatibility | PASS | Valid personal records without collection metadata loaded from IndexedDB. Existing curated cards remained visible. Paper Boat opened the bundled four-page player. No schema migration was required. |

## Approved transcripts and live planning

The same fictional memories were used locally and for provider checks. Chrome used synthetic WAV audio. The approval test began with a saved manual transcript, bypassing microphone capture and transcription.

| Memory | Ordered local result | Live Gemini 3.1 Flash Lite after fix |
| --- | --- | --- |
| Short | 2 — grandmother pours tea, then a cup is carried to father | PASS — 2 validated pages covering 0–12 seconds |
| Medium | 5 — Mysore home, cousins arrive, pickle preparation, taking the jar, discovery | BLOCKED — PROVIDER. Two HTTP 200 responses failed transcript grounding. The retry supplied three raw scenes, none accepted as a plan. The local result remained five pages. |
| Long | 10 — packing, station, train, cousins, courtyard, sweets, rangoli, lamps, flute, sleep | PASS — 5 validated pages covering 0–100 seconds, from packing through sleep. The model grouped multiple events. |

**Configured Gemini planning — BLOCKED — PROVIDER.** The configured gemini-2.5-flash endpoint returned HTTP 404 on all three original requests and on a post-fix short-story check. The browser approval flow also encountered HTTP 404 and retained the playable local story. An in-memory gemini-3.5-flash trial returned HTTP 503 on all three stories including retries. The working gemini-3.1-flash-lite trial was a temporary diagnostic override. No model selection was persisted. The successful alternate-model responses passed the application's schema, grounding checks and timing normalization.

## Illustration and player matrix

Each controlled browser case used one drawable sentence per page. The first image deliberately failed. Other pages received a small generated test PNG. The browser verified the saved image count, original WAV size, visible placeholder, caption text, first and last button protection, Next, Previous, direct last-scene selection, playback, pause and replay to page one. No out-of-range errors were observed.

| Pages | Attempted indexes | Images saved | Player |
| ---: | --- | ---: | --- |
| 2 | 0–1 | 1 | PASS |
| 3 | 0–2 | 2 | PASS |
| 4 | 0–3 | 3 | PASS |
| 5 | 0–4 | 4 | PASS |
| 8 | 0–7 | 7 | PASS |
| 12 | 0–11 | 11 | PASS |

The six-case matrix exercised 34 planned image attempts, 28 successful saves and six deliberate failures. These are controlled results, separate from the two live provider attempts. The six sizes also passed automated page-by-page navigation tests.

| Live image provider | Result | Attempted | Completed | Evidence |
| --- | --- | ---: | ---: | --- |
| Cloudflare, configured provider | PASS | 1 | 1 | Page 5 of 5 returned HTTP 200 with JPEG signature FF D8 FF. |
| Gemini, temporary provider selection | BLOCKED — PROVIDER | 1 | 0 | Model metadata returned HTTP 200. The generation POST returned HTTP 429 and IMAGE_QUOTA_EXHAUSTED. |

Only one live image was requested from each provider. No assessment of artistic quality or sustained live throughput was made.

## Explorer cases

| Approved memory | Verified collections |
| --- | --- |
| Holi in the courtyard | Our Festivals, Family Memories |
| Mother taught me rasam | Family Recipes, Family Traditions, Family Memories |
| Watching clouds | Family Memories |
| Grandmother prepared Deepavali sweets | Grandma's Childhood, Our Festivals, Family Recipes, Family Memories |

The checks compared the four case cards in each of these five collections, including zero matches where expected, before and after reload. Classification is derived from stored text and tags. It is keyword-based and can miss unfamiliar phrasing. The local visual recognizer may leave unsupported actions unillustrated.

## Confirmed Member 2 bugs and fixes

1. **Gemini schema complexity.** Flash Lite returned HTTP 400 because the structured response grammar had too many states. Removing only the scene array's provider-side maximum in an isolated request produced a valid two-page plan. Updated `src/lib/storyboard-planning.ts` and `src/test/watercolor-prompt.test.ts`. The prompt retains 2–12, the provider schema retains the minimum, and both server validators retain the maximum. An oversized response triggers fallback rather than being saved.
2. **Fractional audio seeks.** Chrome returned 3.333333 seconds for a seek to 10/3, leaving a three-page story on page one. Reproduced with a longer wait. Added a one-microsecond comparison tolerance in `src/routes/stories.$storyId_.play.tsx` and simulated truncated audio times in `src/test/story-player-smoke.test.tsx`. All six browser sizes subsequently passed.

## Automated validation

| Command | Result | Details |
| --- | --- | --- |
| `bun run test` | PASS | Exit 0. 119 passed, 0 failed, 3 skipped out of 122. 18 files passed and one skipped. Duration 14.38 seconds. |
| `bunx tsc --noEmit` | PASS | Exit 0. No TypeScript errors. |
| `bun run build` | PASS | Exit 0. Local Vite and Nitro build only. |
| `git diff --check` | PASS | Exit 0. |
| `bun run lint` | FAIL | Exit 1. 13,852 errors and 8 warnings. |

The skipped suite contains three opt-in Gemini diagnostics. Live planning and image tests were executed separately. Lint reported 13,611 carriage-return deletions, 240 other Prettier errors and one existing no-misleading-character-class error in the paper-boat evidence regex in `src/lib/storyboard-planning.ts`. The regex is also present in HEAD. No repository-wide formatting or lint suppression was applied.

## Scope and limitations

All application work stayed local. Only the explicitly requested live provider checks sent fictional content to provider APIs. No private recordings, credentials or raw provider payloads are included here. Browser verification used fresh isolated Chrome profiles. No real family data was deleted. The original working tree already contained implementation changes and an untracked package-lock.json. They were preserved. The four files above and this report are the intentional changes from verification.

No Member 1 audio, transcription, language detection, chunking, silence or noise processing code was changed. No production URL, Render settings, remote configuration or Git history was changed. Nothing was committed, pushed or deployed.

