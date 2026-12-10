// The worlds the look.draft set drafts for: a few lines of profile and voice written for this set, in the manner of what
// a built world's profile holds (src/looks/draft.ts, worldBrief). Synthetic: no book text, so a run needs no database
// beyond the one every run is recorded in.
import type { DraftInput } from "@/src/looks/prompt";

export type WorldKey = "holmes" | "austen" | "packet";

export const WORLD_KEYS = ["holmes", "austen", "packet"] as const;

export const WORLD_MATERIAL: Record<WorldKey, Omit<DraftInput, "steer" | "brief">> = {
  holmes: {
    worldName: "A Baker Street casebook",
    profile: [
      { label: "Summary", text: "A consulting detective and his friend take the cases that Scotland Yard cannot, told by the friend after the fact." },
      { label: "Period", text: "London in the 1880s and 1890s." },
      { label: "Setting", text: "Lodgings, consulting rooms, railway termini and river fog; the city at night under gas." },
      { label: "Social order", text: "A world of clients, landladies, police inspectors and gentlemen with something to hide, kept in order by reputation." },
    ],
    voice: [
      { label: "Point of view", text: "First person, the friend, writing up a case years later." },
      { label: "Tense", text: "Past." },
      { label: "Rhythm", text: "Plain, brisk narration that slows for a description and quickens for a deduction." },
      { label: "Diction", text: "Educated, exact, a little formal; dry humour." },
    ],
    devices: [
      { name: "The case ledger", text: "The friend's notebook, quoted and dated." },
      { name: "A client's letter", text: "A letter or a telegram sets a case going." },
    ],
    passages: [
      "It was a dull evening, and the fog stood in the window like wet wool. My friend had not spoken for an hour.",
      "She laid the letter on the table with the care of one who has read it too often.",
    ],
  },
  austen: {
    worldName: "A Hertfordshire neighbourhood",
    profile: [
      { label: "Summary", text: "Five sisters, a country neighbourhood and the question of who will marry whom, and on what terms." },
      { label: "Period", text: "England, the 1810s, in the Regency." },
      { label: "Setting", text: "Drawing rooms, assembly rooms, a parsonage, great houses and the lanes between them." },
      { label: "Social order", text: "Rank, property and manners decide who may speak to whom; a good marriage is the chief career open to a woman." },
    ],
    voice: [
      { label: "Point of view", text: "Third person, close to one young woman, with an ironic narrator above her." },
      { label: "Tense", text: "Past." },
      { label: "Rhythm", text: "Long balanced sentences, then a short one that turns the joke." },
      { label: "Diction", text: "Polished and ironical; manners shown in what is not said." },
    ],
    devices: [{ name: "Letters", text: "Letters between sisters carry news and argument." }],
    passages: [
      "It is a truth universally acknowledged that a single man in possession of a good fortune must be in want of a wife.",
      "Her mother's nerves were a subject on which the whole house had learned to say nothing.",
    ],
  },
  packet: {
    worldName: "The packet ship Marguerite",
    profile: [
      { label: "Summary", text: "A mail packet makes the crossing between two ports, and the people aboard keep each other's secrets for eleven days." },
      { label: "Period", text: "The 1850s." },
      { label: "Setting", text: "A wooden ship at sea: the saloon, the cabins, the quarterdeck, the harbour lamps at either end." },
      { label: "Social order", text: "A strict system of watches and a captain's word; passengers are ranked by the cabin they paid for." },
    ],
    voice: [
      { label: "Point of view", text: "Third person, close to the purser's assistant, who keeps the ship's log." },
      { label: "Tense", text: "Past." },
      { label: "Rhythm", text: "Short entries and short scenes, like log lines, opening into longer evenings below." },
      { label: "Diction", text: "Sea terms used lightly; a dry, observant register." },
    ],
    devices: [{ name: "The ship's log", text: "Entries in the log, dated by watch, frame each part." }],
    passages: ["Wind south-west, a steady four; the assistant purser entered it in the log and the passenger list below it, in the same hand."],
  },
};
