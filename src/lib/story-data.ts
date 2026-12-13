import type { TranscriptSegment } from "./gemini-types";
import type { SceneImageStatus } from "./media-db";

export interface StoryScene {
  id: string;
  image: string;
  placeholderImage?: string;
  caption: string;
  originalCaption: string;
  startSec: number;
  endSec: number;
  imagePrompt?: string;
  imageStatus?: SceneImageStatus;
  imageError?: string;
}

export interface StoryItem {
  captionSegments?: TranscriptSegment[];
  id: string;
  title: string;
  storyteller: string;
  language: string;
  era: string;
  durationSec: number;
  coverImage: string;
  summary: string;
  tags: string[];
  collectionId: string;
  isFavorite: boolean;
  isShared: boolean;
  isSample?: boolean;
  audioUrl?: string;
  audioMimeType?: string;
  verbatimTranscript?: string;
  approvedTranscript?: string;
  facts?: string[];
  visualGuide?: string;
  createdAt?: string;
  hasThenAndNow?: boolean;
  thenImage?: string;
  nowImage?: string;
  activityPrompt?: string;
  scenes: StoryScene[];
}

export interface ConstellationNode {
  id: string;
  label: string;
  storyId: string;
  storyteller: string;
  year: string;
  image: string;
  x: number; // percentage of the unzoomed viewport
  y: number; // percentage of the unzoomed viewport
  snippet: string;
}

export interface FamilyCollection {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  storyIds: string[];
}

export const LANGUAGES = ["Auto Detect", "Kannada", "Hindi", "Tamil", "Telugu", "English"] as const;

export const INITIAL_STORIES: StoryItem[] = [
  {
    id: "paper-boats",
    title: "The Paper Boats",
    storyteller: "Ajji",
    language: "Kannada",
    era: "July Monsoons, 1962",
    durationSec: 84,
    coverImage: "/illustrations/paper-boats-rain.png",
    summary: "A rainy day, paper boats, and a childhood full of joy...",
    tags: ["Childhood", "Monsoon", "Family"],
    collectionId: "grandmas-childhood",
    isFavorite: true,
    isShared: true,
    isSample: true,
    hasThenAndNow: true,
    thenImage: "/illustrations/paper-boats-rain.png",
    nowImage: "/illustrations/then-now-together.png",
    activityPrompt: "Let's make paper boats together!",
    scenes: [
      {
        id: "pb-1",
        image: "/illustrations/paper-boats-rain.png",
        caption: "When I was your age, we used to make paper boats....",
        originalCaption: "ನಾನು ನಿನ್ನ ವಯಸ್ಸಿನವಳಾಗಿದ್ದಾಗ, ನಾವು ಕಾಗದದ ದೋಣಿಗಳನ್ನು ಮಾಡುತ್ತಿದ್ದೆವು....",
        startSec: 0,
        endSec: 21,
      },
      {
        id: "pb-2",
        image: "/illustrations/scene-verandah.png",
        caption: "My brother and I sat on the cool red verandah folding old newspapers.",
        originalCaption:
          "ನನ್ನ ತಮ್ಮ ಮತ್ತು ನಾನು ಜಗುಲಿಯಲ್ಲಿ ಕುಳಿತು ಹಳೆಯ ಪತ್ರಿಕೆಗಳಿಂದ ದೋಣಿ ಮಡಚುತ್ತಿದ್ದೆವು.",
        startSec: 21,
        endSec: 42,
      },
      {
        id: "pb-3",
        image: "/illustrations/scene-puddle-stream.png",
        caption: "We raced our little white fleet down the rain-filled village lane.",
        originalCaption: "ಮಳೆಯ ನೀರಿನಲ್ಲಿ ನಮ್ಮ ಪುಟ್ಟ ದೋಣಿಗಳನ್ನು ಓಡಿಸುತ್ತಾ ನಗುತ್ತಿದ್ದೆವು.",
        startSec: 42,
        endSec: 63,
      },
      {
        id: "pb-4",
        image: "/illustrations/scene-lantern-evening.png",
        caption: "At dusk, Amma called us in with warm tumblers of spiced milk by the lantern.",
        originalCaption: "ಸಂಜೆ ದೀಪದ ಬೆಳಕಿನಲ್ಲಿ ಅಮ್ಮ ಬಿಸಿ ಹಾಲು ಕೊಟ್ಟು ನಮ್ಮನ್ನು ಕರೆಯುತ್ತಿದ್ದರು.",
        startSec: 63,
        endSec: 84,
      },
    ],
  },
  {
    id: "deepavali-magic",
    title: "Deepavali Magic",
    storyteller: "Ajji",
    language: "Kannada",
    era: "Autumn Festival, 1968",
    durationSec: 72,
    coverImage: "/illustrations/deepavali-diyas.png",
    summary: "Rows of hand-molded clay diyas turning the courtyard into a sea of golden light.",
    tags: ["Festivals", "Tradition", "Warmth"],
    collectionId: "our-festivals",
    isFavorite: false,
    isShared: true,
    isSample: true,
    scenes: [
      {
        id: "dm-1",
        image: "/illustrations/deepavali-diyas.png",
        caption: "Every Deepavali eve, we lined fifty earthen diyas along the courtyard wall.",
        originalCaption:
          "ಪ್ರತಿ ದೀಪಾವಳಿಯಂದು ಅಂಗಳದ ಗೋಡೆಯ ಮೇಲೆ ಐವತ್ತು ಮಣ್ಣಿನ ದೀಪಗಳನ್ನು ಹಚ್ಚುತ್ತಿದ್ದೆವು.",
        startSec: 0,
        endSec: 24,
      },
      {
        id: "dm-2",
        image: "/illustrations/scene-lantern-evening.png",
        caption:
          "The scent of jasmine, sesame oil, and warm jaggery sweets filled the whole house.",
        originalCaption: "ಮಲ್ಲಿಗೆ, ಎಳ್ಳೆಣ್ಣೆ ಮತ್ತು ಬೆಲ್ಲದ ಸಿಹಿಯ ಪರಿಮಳ ಮನೆ ತುಂಬಾ ಹರಡುತ್ತಿತ್ತು.",
        startSec: 24,
        endSec: 48,
      },
      {
        id: "dm-3",
        image: "/illustrations/welcome-hero.png",
        caption: "Grandfather told us every tiny flame carried a blessing for the year ahead.",
        originalCaption:
          "ಪ್ರತಿ ದೀಪದ ಜ್ಯೋತಿಯೂ ಹೊಸ ವರ್ಷಕ್ಕೆ ಆಶೀರ್ವಾದ ತರುತ್ತದೆ ಎಂದು ತಾತ ಹೇಳುತ್ತಿದ್ದರು.",
        startSec: 48,
        endSec: 72,
      },
    ],
  },
  {
    id: "grandpas-train-ride",
    title: "Grandpa's Train Ride",
    storyteller: "Ajja",
    language: "Hindi",
    era: "Summer Holidays, 1965",
    durationSec: 78,
    coverImage: "/illustrations/steam-train.png",
    summary:
      "A rattling steam locomotive winding through misty green hills toward grandmother's village.",
    tags: ["Travel", "Childhood", "Adventure"],
    collectionId: "funny-moments",
    isFavorite: false,
    isShared: false,
    isSample: true,
    scenes: [
      {
        id: "gt-1",
        image: "/illustrations/steam-train.png",
        caption:
          "The steam engine whistled twice as we rolled past emerald valleys and stone bridges.",
        originalCaption:
          "हरी वादियों और पत्थरों के पुल से गुजरते हुए भाप के इंजन ने दो बार सीटी बजाई।",
        startSec: 0,
        endSec: 26,
      },
      {
        id: "gt-2",
        image: "/illustrations/mango-grove.png",
        caption: "At every station, we leaned out the window for baskets of sweet yellow mangoes.",
        originalCaption: "हर स्टेशन पर हम खिड़की से झांककर मीठे आमों की टोकरी खरीदते थे।",
        startSec: 26,
        endSec: 52,
      },
      {
        id: "gt-3",
        image: "/illustrations/banyan-tree.png",
        caption: "By evening, the old banyan tree at the village gate welcomed us home.",
        originalCaption: "शाम होते-होते गांव के बरगद के पेड़ ने हमारा स्वागत किया।",
        startSec: 52,
        endSec: 78,
      },
    ],
  },
];

export const CONSTELLATION_NODES: ConstellationNode[] = [
  {
    id: "node-boat",
    label: "Paper Boat",
    storyId: "paper-boats",
    storyteller: "Ajji",
    year: "1962",
    image: "/illustrations/scene-puddle-stream.png",
    x: 22,
    y: 34,
    snippet: "July monsoons on the village lane, folding white newspaper boats with her brother.",
  },
  {
    id: "node-diya",
    label: "Diya",
    storyId: "deepavali-magic",
    storyteller: "Ajji",
    year: "1968",
    image: "/illustrations/deepavali-diyas.png",
    x: 78,
    y: 33,
    snippet: "Fifty hand-lit terracotta oil lamps glowing across the courtyard at dusk.",
  },
  {
    id: "node-village",
    label: "Village House",
    storyId: "paper-boats",
    storyteller: "Ajji & Ajja",
    year: "1958",
    image: "/illustrations/storybook-cottage.png",
    x: 50,
    y: 49,
    snippet: "The red-tiled ancestral home where three generations gathered every summer.",
  },
  {
    id: "node-train",
    label: "Steam Train",
    storyId: "grandpas-train-ride",
    storyteller: "Ajja",
    year: "1965",
    image: "/illustrations/steam-train.png",
    x: 82,
    y: 57,
    snippet: "Chugging across misty Western Ghats bridges with windows wide open.",
  },
  {
    id: "node-banyan",
    label: "Banyan Tree",
    storyId: "grandpas-train-ride",
    storyteller: "Great-Grandpa",
    year: "1945",
    image: "/illustrations/banyan-tree.png",
    x: 20,
    y: 66,
    snippet: "Swinging from aerial roots under the cool shade of the village banyan.",
  },
  {
    id: "node-mango",
    label: "Mango Grove",
    storyId: "deepavali-magic",
    storyteller: "Ajja",
    year: "1971",
    image: "/illustrations/mango-grove.png",
    x: 68,
    y: 74,
    snippet: "Baskets of sun-ripened summer mangoes and secret pickle recipes.",
  },
];

export const CONSTELLATION_EDGES: Array<[string, string]> = [
  ["node-boat", "node-diya"],
  ["node-boat", "node-village"],
  ["node-diya", "node-village"],
  ["node-village", "node-train"],
  ["node-village", "node-banyan"],
  ["node-village", "node-mango"],
  ["node-banyan", "node-mango"],
  ["node-train", "node-mango"],
];

export const FAMILY_COLLECTIONS: FamilyCollection[] = [
  {
    id: "grandmas-childhood",
    title: "Grandma's Childhood",
    subtitle: "Monsoons, courtyards & games",
    image: "/illustrations/welcome-hero.png",
    storyIds: ["paper-boats"],
  },
  {
    id: "our-festivals",
    title: "Our Festivals",
    subtitle: "Diyas, rangoli & celebrations",
    image: "/illustrations/deepavali-diyas.png",
    storyIds: ["deepavali-magic"],
  },
  {
    id: "family-recipes",
    title: "Family Recipes",
    subtitle: "Mango groves & kitchen tales",
    image: "/illustrations/mango-grove.png",
    storyIds: ["deepavali-magic", "paper-boats"],
  },
  {
    id: "funny-moments",
    title: "Funny Family Moments",
    subtitle: "Train rides & playful mischief",
    image: "/illustrations/banyan-tree.png",
    storyIds: ["grandpas-train-ride"],
  },
  {
    id: "family-traditions",
    title: "Family Traditions",
    subtitle: "Customs and lessons passed down",
    image: "/illustrations/welcome-hero.png",
    storyIds: [],
  },
  {
    id: "family-memories",
    title: "Family Memories",
    subtitle: "Every recording on this device",
    image: "/illustrations/storybook-cottage.png",
    storyIds: [],
  },
];

export function formatTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function originalCaptionLanguage(caption: string, storyLanguage: string): string {
  const devanagari = /[\u0900-\u097f]/u.test(caption);
  const kannada = /[\u0c80-\u0cff]/u.test(caption);
  if (devanagari && kannada) return "original captions";
  // Older recordings used Kannada as the auto-detect default.
  if (devanagari)
    return /^(Kannada|Hindi|Auto Detect|Original speech)$/i.test(storyLanguage)
      ? "Hindi"
      : storyLanguage;
  if (kannada) return "Kannada";
  if (/^(Auto Detect|Original speech)$/i.test(storyLanguage)) return "original captions";
  return storyLanguage || "original captions";
}
