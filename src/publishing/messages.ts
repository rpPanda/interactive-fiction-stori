// Words readers and authors see about a world's visibility. No imports: pages, actions and client components all use them.
export const WORLD_CLOSED = "This world has been closed by its author.";
export const NOT_READY_FOR_STORY = "This world is not ready for a story yet.";
export const TAKEN_DOWN = "Taken down after a report. It can’t be opened to readers until it is restored.";
export const MARK_READY_FIRST = "Mark it ready first.";
export const DISCOVERY_NEEDS_PUBLIC = "Mark the world ready and list it to everyone on ifstori before you let search engines list its samples.";
export const DISCOVERY_STALE = "This world changed after the page was shown. Reload the page and choose again.";

/** Why a world's sample stories cannot be listed yet: `short` for the checklist line, `say` and the fix beside the choice. */
export const LISTING_BLOCKS = {
  "taken-down": { short: "taken down", say: "Taken down, so it cannot be listed until it is restored.", fix: null },
  archived: { short: "archived", say: "Archived, so it cannot be listed.", fix: null },
  "not-public": { short: "not open to everyone on ifstori", say: "Not open to everyone on ifstori.", fix: { text: "Change who can read it", href: "#who" } },
  "no-rating": { short: "no rating", say: "No rating yet.", fix: { text: "Choose a rating", href: "#rating" } },
  "not-ready": { short: "not marked ready", say: "Not marked ready for a story.", fix: { text: "Mark it ready", href: "#press-h" } },
} as const;
export type ListingBlock = keyof typeof LISTING_BLOCKS;

/** The three choices of who can read a world, as the author sees them. */
export const WHO_CAN_READ = [
  { value: "private", label: "Only you, to try it yourself", note: "Nobody else can find it or begin a story. You can begin a story in it straight away." },
  { value: "unlisted", label: "People you send a link to", note: "Anyone with the link can begin. It isn’t listed anywhere." },
  { value: "public", label: "Everyone on ifstori", note: "Listed on the front page for every reader." },
] as const;

/** The three choices of who can read an edition, as its owner sees them. A signed-out reader is named only once the owner allows it (editionAudience). */
export const EDITION_WHO_CAN_READ = [
  { value: "private", label: "Only you", note: "Nobody else can open it." },
  { value: "unlisted", label: "Signed-in readers with the link", note: "Only signed-in readers with the link can open it. It is listed nowhere." },
  { value: "public", label: "Any signed-in reader", note: "Listed under the stories set in its world." },
] as const;

/**
 * Who can open an edition now, in the words its owner sees beside it. "Anyone" is said only where the owner has allowed signed-out
 * readers (webReaders: G2's consent, which holds only for a public edition in a world open to others).
 */
export function editionAudience(edition: { visibility: "private" | "unlisted" | "public"; webReaders: boolean; worldOpen: boolean; takenDown: boolean }): string {
  if (edition.takenDown) return "It has been taken down, so only you can open it.";
  if (!edition.worldOpen) return "Its world is private, so this stays yours.";
  if (edition.webReaders) return "Anyone with the link can read it, signed in or not. You have allowed this.";
  if (edition.visibility === "public") return "Any signed-in reader can open it. It is listed under the stories set in its world.";
  if (edition.visibility === "unlisted") return "Signed-in readers with the link can open it. It is listed nowhere.";
  return "Only you can open it.";
}
