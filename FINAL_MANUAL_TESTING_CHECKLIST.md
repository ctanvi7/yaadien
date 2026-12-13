# FINAL MANUAL TESTING CHECKLIST — YAADEIN

Use this checklist to verify the integrated application in a live browser before committing and pushing.

## 1. Audio Recording & Transcription (Member 1)
- [ ] Open `/record` and record a short English memory (10–20s) without selecting a language.
- [ ] Verify automatic language detection and accurate transcript.
- [ ] Record a memory with natural 2–3 second pauses; verify no premature cutoff.
- [ ] Test Hindi, Kannada, Tamil, and Telugu recordings; verify native script preservation.
- [ ] Edit the transcript in the review step, approve it, and verify original audio playback works.
- [ ] Test manual transcript fallback when transcription is unavailable.

## 2. Story Generation & Illustrations (Member 2)
- [ ] Generate a story from a short memory and verify it has at least **4 pages**.
- [ ] Generate a story from a long/detailed memory and verify it has up to **12 pages** in chronological order.
- [ ] Verify each page has an illustration (or graceful fallback/placeholder if provider quota is exhausted) and remains playable.

## 3. Story Player
- [ ] Play a newly generated 4–12 page story; verify captions, audio sync, and page navigation.
- [ ] Play a previously saved 2-page legacy story; verify backward compatibility.

## 4. Family Bookshelf & Collections
- [ ] Open `/explorer` and verify the newly created story appears automatically.
- [ ] Test search, favorites toggle, and page refresh persistence.
- [ ] Verify automatic collection classification and multi-collection membership.
- [ ] Delete a test story and verify it is removed from Bookshelf.

## 5. Constellation
- [ ] Open `/constellation` and verify new stories appear as nodes.
- [ ] Test zoom, pan, and reset controls.
- [ ] Verify deleted stories are removed from the Constellation.
