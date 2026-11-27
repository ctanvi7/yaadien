# Yaadien

Build a mobile-first React and TypeScript Progressive Web App named "Yaadein" (brand title displayed as "KATHA - Stories that belong to you" matching the provided design mockup image).

Yaadein is a voice-first Indian family memory app where grandparents record childhood memories in their own languages, transformed into gently animated watercolor storybooks narrated in their original voices.

For this stage, build the complete frontend, working navigation, interactive states, and audio playback experience matching the attached design screens (`image.png`). Do not connect external AI APIs yet; use realistic local demo states and audio.

VISUAL DESIGN & ART DIRECTION (Follow `image.png` exactly):
The entire application must resemble a nostalgic, hand-painted Indian children's storybook:
- Warm ivory aged-paper backgrounds (#F8EEDB / textured parchment feel)
- Sage green (#73866B) for primary recording buttons and accents
- Deep forest green (#385A48)
- Dusty monsoon blue (#8CA6AD)
- Faded mustard (#D6B56E)
- Soft terracotta (#B97D63)
- Cormorant Garamond serif typography for titles, storybook headings, and quotes
- DM Sans for buttons, navigation tabs, and system controls
- Delicate pencil outlines, botanical watercolor borders (leaves, jasmine, wildflowers), paper grain texture, and authentic hand-painted watercolor illustrations.
- Evoke classic Indian childhood nostalgia: monsoon rain on terracotta tiles, paper boats floating in puddles, brass diyas, steam trains, village courtyards, and grandmother-grandchild warmth.
- Never use generic SaaS cards, neon gradients, 3D cartoons, or emojis in place of illustrations.

CORE ELDER-FIRST DESIGN PRINCIPLE:
Grandparents tell stories. They shouldn't have to learn software to preserve them.
The primary recording flow is voice-first, with giant tap targets, high contrast, gentle spoken/audio guidance, and zero required typing. An optional "Family Helper Mode" allows grandchildren to assist without complicating the elder's direct experience.

SCREENS TO BUILD (matching the 10 panels in the attached reference image):

1. WELCOME / HERO ("KATHA - Stories that belong to you"):
- Full-screen watercolor illustration of a grandmother in a cotton saree and young granddaughter seated together looking out toward a village landscape with tiled houses and trees.
- Centered elegant serif wordmark "KATHA" with small botanical leaf icon, subtitle "Stories that belong to you."
- Primary action pill button: "Begin Journey →" (leads directly into Record Memory or My Stories).
- Subtle top corner language selector ("Auto Detect", "Kannada", "Hindi", "English") and helper toggle.

2. RECORD MEMORY ("Tell us a memory..."):
- Warm paper background with delicate floral watercolor corner borders.
- Header: "Tell us a memory...", subtitle "Share a moment from your life that you wish your grandchildren could experience."
- Centerpiece: Oversized circular sage-green microphone button with mic icon ("Tap to record"), pulsing during active recording.
- Decorative watercolor sound waveform that animates while speaking.
- Controls: "Preview" button to listen back, Stop/Done action.
- Automatic language detection enabled by default with seamless Kannada, Hindi, and English support.

3. MEMORY PROCESSING & SPOKEN VERIFICATION ("Turning your memory into a story...✨"):
- Whimsical watercolor illustration of an open storybook with a glowing traditional cottage and tree emerging from the pages, accompanied by a small sparrow.
- Title: "Turning your memory into a story...✨"
- Progress checklist:
  ✓ Understanding your story
  ✓ Creating scenes
  ✓ Adding beautiful illustrations
  with animated progress indicator.
- Interactive Spoken Verification dialogue: The app reads out a brief summary ("Ajji remembers making paper boats during the July monsoons...") and asks: "Have I understood your memory correctly?"
- Allows natural confirmation:
  - "Yes, that's right" (advances to story)
  - "No, it was my brother, not my cousin" (simulates detail correction)
  - "Let me tell that part again"
- Keeps original audio recording untouched as the heirloom.

4. STORY PLAYER ("The Paper Boats"):
- Full-screen watercolor illustration of a young Indian girl crouching in monsoon rain, launching paper boats down streaming water past village tiled-roof houses.
- Synchronized subtitle caption card: "When I was your age, we used to make paper boats...."
- Audio player controls: timecode (0:12 / 1:24), rewind 15s, circular play/pause button, forward 15s.
- Ambient monsoon audio toggle (rain on tiles), font size toggle (Aa), and full-screen view.
- 4 sequential scenes that can be navigated or auto-advanced with the audio narration.

5. MY STORIES (Library & Bookshelf):
- Header "My Stories" with search icon and user profile avatar.
- Filter pills: "All", "Favorites", "Shared".
- Rich watercolor book-cover cards:
  - "The Paper Boats" by Ajji (with video/audio play badge, favorited red heart)
  - "Deepavali Magic" by Ajji (illustration of glowing terracotta diyas)
  - "Grandpa's Train Ride" by Ajja (illustration of vintage Indian steam train passing through green hills)
- Bottom navigation bar: Home, Map (Constellation), Family, Settings.

6. MEMORY CONSTELLATION ("Our Memory Constellation"):
- Deep twilight sky background dotted with stars and watercolor botanical leaves.
- Subtitle: "A constellation of memories, for generations.✨"
- Interactive glowing nodes connecting family stories across generations: Paper Boat, Diya, Village House, Banyan Tree, Train, Mango Grove.
- Tapping any constellation node opens its preview card. Bottom button: "Explore Family Stories →".

7. STORY DETAIL & COVER VIEW:
- Detailed story view for "The Paper Boats - A memory by Ajji".
- Watercolor artwork header, category pills: [Childhood] [Monsoon] [Family].
- Summary: "A rainy day, paper boats, and a childhood full of joy..."
- Prominent "Play Story" button and "Related Memories" thumbnails.

8. THEN & NOW ("Some memories are better when lived twice. 💛"):
- Split comparison cards:
  - "Then": Watercolor of the little girl making paper boats in the rain.
  - "Now": Watercolor of Ajji sitting side-by-side with her granddaughter folding paper boats together today.
- Call to action: "Let's make paper boats together! / Start Activity →".

9. LITTLE EXPLORER / COLLECTIONS:
- "Hello, Little Explorer! 🌿 / Stories from your family".
- Grid of curated family collection cards: "Grandma's Childhood", "Our Festivals", "Family Recipes", "Funny Family Moments".

10. SETTINGS:
- Language preferences:
  - Original Storyteller Language: Kannada (with picker for Hindi, Tamil, Telugu, English)
  - Translation: English
- Toggles: "Screen-off audio mode", "Gentle animations", "Auto-play stories".
- Menu items: "Family sharing >", "Privacy & Safety >".
- Adorable sleeping orange cat watercolor illustration at the bottom.

NAVIGATION & FLOW:
- Cohesive bottom navigation bar across main screens (Home, Map, Family, Settings) styled in aged paper and soft sage accents.
- Seamless flow from Welcome → Record → Processing/Verification → Story Player → Bookshelf.
- Responsive mobile-first layout with smooth transitions using Motion for React.

Explain what was built and highlight how the screens match the provided artwork.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/5843357a-fe5b-4e36-99af-a9c08a486857).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
