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
