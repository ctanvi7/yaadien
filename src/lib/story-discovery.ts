import { CONSTELLATION_NODES, type FamilyCollection, type StoryItem } from "./story-data";

const themes: Record<string, RegExp> = {
  "grandmas-childhood":
    /\b(grandma|grandmother|granny|ajji|nani|dadi|childhood|schooldays)\b|दादी|नानी|ಅಜ್ಜಿ|बचपन/i,
  "our-festivals":
    /\b(festivals?|diwali|deepavali|holi|eid|christmas|pongal|onam|rangoli|diyas?)\b|दीपावली|दिवाली|ಹಬ್ಬ|ದೀಪಾವಳಿ/i,
  "family-recipes":
    /\b(recipes?|cook(?:ed|ing)?|kitchen|rasam|pickle|sweets|laddoo|dosa|biryani|baking)\b|रसोई|मिठाई|अचार|ಅಡುಗೆ|ಉಪ್ಪಿನಕಾಯಿ/i,
  "funny-moments": /\b(funny|laughed|laughter|pranks?|mischief|jokes?|giggles?)\b|मज़ाक|हँस|ನಗು/i,
  "family-traditions":
    /\b(traditions?|rituals?|every (?:year|summer|winter)|taught|passed down|customs?)\b|परंपरा|सिखाया|ಕಲಿಸಿದ/i,
};

// Recompute from persisted metadata so old records and updated plans use the same rules.
export function belongsToCollection(story: StoryItem, collection: FamilyCollection) {
  if (story.isSample) return collection.storyIds.includes(story.id);
  if (collection.id === "family-memories") return true;
  const text = [
    story.title,
    story.summary,
    story.tags?.join(" "),
    story.approvedTranscript ||
      story.verbatimTranscript ||
      story.scenes.map((s) => s.originalCaption || s.caption).join(" "),
  ].join(" ");
  return themes[collection.id]?.test(text) ?? false;
}

export function memoryNodes(stories: StoryItem[]) {
  const personal = stories.filter((s) => !s.isSample).sort((a, b) => a.id.localeCompare(b.id));
  let ring = 1;
  let slot = 0;
  const nodes = personal.map((story) => {
    const angle = (2 * Math.PI * slot) / (10 * ring) - Math.PI / 2;
    const radius = 29 + 26 * ring;
    if (++slot === 10 * ring) {
      ring++;
      slot = 0;
    }
    return {
      id: "personal-" + story.id,
      storyId: story.id,
      label: story.title,
      storyteller: story.storyteller,
      year: story.createdAt?.slice(0, 4) || story.era,
      image: story.coverImage,
      snippet: story.summary,
      x: 50 + radius * Math.cos(angle),
      y: 50 + radius * Math.sin(angle),
    };
  });
  return [...CONSTELLATION_NODES, ...nodes];
}
