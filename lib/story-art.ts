/** Story art addresses are versioned because their response is cached as immutable. */
export const STORY_ART_VERSION = "v1";
export const STORY_ART_FILES = [
  "a-room-in-baker-street.webp",
  "baker-street.webp",
  "below-wapping.webp",
  "brook-street.webp",
  "hanway-street.webp",
  "horseferry-road.webp",
  "lamplighters-ledger.webp",
  "meryton.webp",
  "mount-street.webp",
  "peaks-in-december.webp",
  "purvis-lodge.webp",
  "winter-engagement.webp",
] as const;

export type StoryArtFile = (typeof STORY_ART_FILES)[number];

export const storyArtSrc = (name: StoryArtFile) => `/story-art/${STORY_ART_VERSION}/${name}`;
