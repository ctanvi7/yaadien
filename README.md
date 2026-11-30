# Yaadein

Tell a family memory and revisit it in the storyteller’s own voice.

## Run with Docker

```sh
docker compose up --build
```

Open http://localhost:3000. The container runs the existing TanStack Start server with Nitro’s Node preset. No API key or .env is required. From the recording screen select **Use Sample Story** to open the bundled Paper Boats demo. All illustrations are included in the repository.

For local development with Node 24 and Bun installed, run `bun install --frozen-lockfile`, then `npm run dev -- --host 0.0.0.0 --port 3000`.

## Record a real memory

1. Record or upload an audio clip. Microphone recording needs localhost or HTTPS.
2. Submit the recording for transcription, review it, and approve it explicitly. Correct details using text or a short recording if needed.
3. Yaadein saves the approved story on this browser and requests four watercolor illustrations. If a scene cannot be illustrated, retry it or open the audio story.
4. Open the saved story again from **My Stories**. Original recordings and illustrations stay in IndexedDB on this browser. Clearing site data removes these stories.

Full transcription and image generation require optional Gemini credentials. Copy .env.example to .env and set GEMINI_API_KEY for Docker Compose, or export the variables in your shell for local development. The key is used by the server. The selected API account must have access to both models. Audio is sent to Gemini after you choose to submit it. Without a key, use the labeled sample or save a real recording as an audio-only story. The sample uses bundled scenes and browser narration.

## Checks

Run `bun run test`, `bunx tsc --noEmit`, and `bun run build`. To exercise storage locally without Gemini, upload an audio file, save as an audio story, open its player, reload, and replay it from My Stories.

### Gemini timeouts and recovery

Set `GEMINI_TEXT_TIMEOUT_MS` and `GEMINI_IMAGE_TIMEOUT_MS` on the server to
override the 45,000 ms text (including background scene planning) and 60,000 ms image budgets. Values from 1,000 to
300,000 ms are accepted. For a local Docker run, try `GEMINI_IMAGE_TIMEOUT_MS=120000`
if images require more time. Keep any reverse proxy or hosting request limit
above the configured budget plus up to five seconds for model validation.

Gemini model lookups check model access and generation capability. When the
catalog omits modality metadata, the actual generation request checks media
compatibility. The server logs the operation, model, attempt, latency, HTTP
status, and a sanitized outcome code. Scene planning can retry once after a temporary HTTP 429 with explicit
retry advice, within the same timeout budget. Timeouts, uncertain network or
gateway errors, and exhausted quotas do not trigger another planning request.
Other model operations keep their own retry policies. Image timeouts and disconnected responses
require an explicit single-scene retry because their provider outcome is unknown.
Approved stories are saved before the painting screen opens. The player opens
automatically after all four images are saved. After 20 seconds, or as soon as a
provider failure prevents completion, you can open with available art and
watercolor placeholders. Personal captions follow the recording by default,
using matching transcript segments or estimated scene timing. Full captions are
available in the player. The open tab upgrades the saved illustration plan when
Gemini responds. A reload can start work that was still queued. If it interrupts
a request already sent, the saved story remains playable and the app avoids
automatically sending the request again.
Open a saved story in My Stories to retry unfinished illustrations without
sending the original audio or rebuilding the scene plan.

### Diagnosing automatic transcription

Voice recognition uses `GEMINI_TRANSCRIPTION_MODEL` (default
`gemini-3.1-flash-lite`) and `GEMINI_TRANSCRIPTION_TIMEOUT_MS` (default
30,000 ms), independently of the story-planning and illustration settings.
The request sends only the original compressed audio and a short verbatim
transcription instruction. It validates the audio container from its bytes
and leaves the saved original untouched.

The browser waits for the configured server budget, including up to five seconds
of Gemini model validation, any configured alternate speech-provider allowance,
and ten seconds for transport. With only Gemini and default settings, the
browser waits up to 45 seconds after sending the request. A reload never
automatically repeats a request already started for that saved recording.
Manual entry remains available during transcription and takes precedence over
a later automatic result.

A model lookup verifies access to metadata. A successful lookup does not
verify audio transcription. Server logs include the request body size, time
to response headers and total duration. A timeout with no response headers
still cannot distinguish request upload from provider processing.

If recognition fails, play the saved clip and type or use keyboard dictation
in the manual transcript field. Review and approve the text before creating
scenes. With no Gemini key, the approved transcript and original voice can
still be saved as an audio story.

An existing OpenAI-compatible speech service can be enabled by setting
`STT_TRANSCRIPTIONS_URL` to its full audio transcription endpoint and
`STT_MODEL` to an accessible multilingual model. Set `STT_API_KEY` only if
that endpoint requires it. It receives the audio after Gemini fails, or as
the only automatic transcription service if Gemini has no key. Enable it
only for a service you authorize to receive recordings. This setting is
optional and no alternate account or service is provisioned.

Opt-in probes require a server key and two non-private 3–5 second spoken
clips. Use a WAV and a recording from the browser/format used for Yaadein.
Name them `short.wav` and `browser.webm` below (adjust the path if the browser
produced a different format). Use the same values as your app's environment.

```sh
RUN_LIVE_GEMINI=1 GEMINI_PROBE_WAV=./short.wav GEMINI_PROBE_BROWSER_AUDIO=./browser.webm \
  npm test -- src/test/gemini-live.test.ts
```

To check DNS/TLS and requests from Docker, put the two clips in a `probes`
directory and run:

```sh
docker build --target build -t yaadein-probe .
docker run --rm --env-file .env -e RUN_LIVE_GEMINI=1 \
  -e GEMINI_PROBE_WAV=/probes/short.wav -e GEMINI_PROBE_BROWSER_AUDIO=/probes/browser.webm \
  -v "$PWD/probes:/probes:ro" yaadein-probe npm test -- src/test/gemini-live.test.ts
```

### Illustration quota

Check the Docker service’s configured model with
`docker compose exec yaadein printenv GEMINI_IMAGE_MODEL`. Check its project
quota in [Google AI Studio](https://aistudio.google.com/rate-limit). A successful
model lookup confirms visibility, but image generation uses a separate quota.
Google does not list a free tier for the default `gemini-2.5-flash-image` model.
Yaadein does not change the model or enable billing automatically.

Yaadein honors the longer of the HTTP Retry-After value and Gemini RetryInfo.
A daily or zero quota ends the batch early. The original voice and captions
remain playable with labeled bundled watercolor artwork for missing scenes.
Open **Retry unfinished illustrations** from the saved player to retry only
the selected scene once quota becomes available.

### Optional Cloudflare Workers AI illustrations

Cloudflare can paint the four scenes while Gemini continues transcription and
scene planning. The story opens first with the original audio, captions and
bundled placeholders. Each successful image is saved separately. To retry a
failed page, open **Retry unfinished illustrations** from the story player.

1. Create or sign in to a [Cloudflare account](https://dash.cloudflare.com/).
   On the Workers AI page, copy the account ID and use **Create a Workers AI API
   Token**. If creating a custom token, scope **Workers AI Read** and
   **Workers AI Edit** to that account. See [Cloudflare’s REST setup guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/).
2. In your local Docker `.env`, set `IMAGE_PROVIDER=cloudflare`, your
   `CLOUDFLARE_ACCOUNT_ID`, and your `CLOUDFLARE_API_TOKEN`. Keep the existing
   Gemini configuration for voice and planning. Keep the token on the server.
   Judges use the storybook as usual and never enter credentials.
3. Run `docker compose up --build -d` and try a short, non-private memory.
   The server uses [FLUX.1 Schnell](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/)
   with four diffusion steps. It sends the shared character and setting guide
   plus the current approved scene description, without sending the audio to
   Cloudflare. Visual continuity is prompt-based and can vary between pages.

The default remains `IMAGE_PROVIDER=gemini`. Use `IMAGE_PROVIDER=none` to
leave the bundled watercolor pages in place. Docker can start with all
credentials blank. Cloudflare’s [Workers AI Free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)
is 10,000 neurons per day across usage on the account, resetting at 00:00 UTC.
Model availability and remaining credits can vary. The app never upgrades
the account. Workers Paid plans can incur overage charges. When the free
allocation is exhausted or generation fails, playback continues with placeholders.

#### Compare watercolor rendering quality

Deepavali Magic references the checked-in `public/illustrations/deepavali-diyas.png`.
It entered the repository in the original Lovable build (`3681920`). The repo
does not record the source model, seed, or a reproducible art-generation recipe.
The bundled art is a visual benchmark independent of live rendering.

The judge configuration keeps **FLUX.1 Schnell** at four steps by default. Try
`CLOUDFLARE_IMAGE_STEPS=8` in the existing Docker `.env` and recreate the service
with `docker compose up -d`. Cloudflare documents up to eight steps and notes
that extra steps may improve detail at the cost of time and quota.
Return the setting to `4` to restore the current judge configuration.
No additional model is selected automatically.

Cloudflare lists [FLUX.2 Klein 9B](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-9b/)
and documents [multipart REST reference images](https://developers.cloudflare.com/changelog/product/workers-ai/2/).
Its response contains base64 image data. The model is priced in the shared
[Workers AI quota](https://developers.cloudflare.com/workers-ai/platform/pricing/)
and is not explicitly listed as billing-required there. Account access and
remaining free quota must still be checked. Run the optional comparison only
on your existing Workers Free account with sufficient remaining allocation.

To compare one non-private scene using your existing token, save its exact
Yaadein visual prompt in `probes/scene.txt`. With FFmpeg available, prepare the
approved style reference, then run the probe locally on Node 22 or later:

```sh
ffmpeg -i public/illustrations/deepavali-diyas.png -vf "scale=500:500:force_original_aspect_ratio=decrease" probes/deepavali-style.png
node --env-file=.env scripts/compare-watercolors.mjs probes/scene.txt probes/deepavali-style.png
```

The probe uses the same scene prompt for Schnell at four and eight steps and
Klein 9B, which additionally receives the style-only image instruction and
the reference. It runs sequentially, saves images under
`probes/watercolor-comparison/`, and records HTTP results and elapsed times
in `results.json`. It does not send your audio or modify saved stories.
Compare characters, actions, essential objects, recurring wardrobe,
reference-subject leakage, paper texture, pigment, and lighting. Repeat with
an adjacent scene to assess continuity. Use dashboard usage deltas for measured
quota. Published rates are 4.80 neurons per 512×512 tile plus 9.60 per step for
Schnell, and 1,363.64 for the first output megapixel plus 181.82 per input
megapixel for Klein 9B. These rates are estimates for the comparison, and actual
visual quality, latency, and usage need an account-authorized live run.

### Optional automatic illustration review

The painting screen lets the storyteller open the player early with
watercolor placeholders. Advanced illustration editing remains available
from the player. The automatic batch reserves up to 90 seconds per sequential
page, including review and transport, for an overall six-minute safety limit.
You can open the saved audio story after 20 seconds while painting continues.
Quota, interrupted requests, and exhausted budgets leave unfinished pages
available for manual retry. The app does not repeat uncertain requests.

Set `ILLUSTRATION_QUALITY_CHECK=true` on the server to try Gemini review of
generated Cloudflare images against their approved scene fields. It is off by
default and uses the existing Gemini key and `GEMINI_VISION_MODEL`
(default `gemini-2.5-flash`). This sends generated art and a scene description
to Gemini, without sending audio or the full transcript. Each grounded page
gets at most one repair and two four-second reviews, with up to ten seconds
for repair. A missing review, unclear result, provider error, or exhausted
quota keeps the original image. This uses the configured accounts' existing
quotas and does not change their billing settings. If review reports
`NOT_FOUND`, check that the configured `GEMINI_VISION_MODEL` is listed for the
same API endpoint and project with `generateContent` support. Debug output
includes the lookup identifier and HTTP status when available.

### Local illustration diagnostics

Set `ILLUSTRATION_DEBUG=true` in your local server or Docker `.env` and
recreate the service. Generate or retry a personal story in the same browser
tab, then open **Advanced illustration options → Illustration diagnostics**.
The copyable report includes the latest request for each of the four pages,
the planning model, timeout, elapsed time, HTTP status and attempt count,
the scene fields (excluding transcript evidence quotes), the initial and
repair prompts, and any optional review. Existing images show no captured
request until regenerated. Credentials, authorization headers and audio are
excluded. Prompts can still contain story details, so keep debugging local
and review the copied report before sharing. Reports are held only in the
requesting tab's memory and disappear when it reloads or closes.

### Verify the illustrated critical path

With Docker and the server-side Gemini and Cloudflare variables from
`.env.example` configured locally, run `docker compose up --build -d` and
`docker compose ps`. Open `http://localhost:3000/record` and record one short
non-private story describing Cinderella arriving at a palace, dancing with a
prince, dropping a glass slipper, and wearing it beside the prince. Approve
the transcript once. Follow the browser's `[yaadein:story]` events and
`docker compose logs -f` for the corresponding Cloudflare job and page
numbers. Check the saved page count, play the original voice, then reload
and reopen from My Stories. Repeat keyless only for the bundled demo or a
local audio-only story.

An explicit planning HTTP 503 may retry once, within the original planning
budget and any provider retry delay. A grounded local scene can still paint
when planning fails. Pages without sufficient evidence keep neutral artwork.
For Cloudflare, the initial HTTP request timeout is the lesser of
`GEMINI_IMAGE_TIMEOUT_MS` and 60 seconds. The browser allows up to 90 seconds
per page including transport and optional review, with the existing
six-minute batch limit. A persisted queued batch can start after a reload.
An already-started batch is not replayed automatically after a tab closes or
reloads. Open the saved story and retry unfinished pages explicitly once the
previous request has ended. Durable processing after tab closure would
require a separate background worker.
