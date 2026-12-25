// The stages' names and the words they are known by, with nothing else, so a page can import them cheaply.

export const STAGES = ["survey", "profile", "relationships", "frame", "facts", "chronology", "derive", "speech", "looks"] as const;
export type StageName = (typeof STAGES)[number];

/** What the stages call themselves in model_call, where it differs from the stage's name here. */
export const CALL_STAGE: Record<StageName, string> = {
  survey: "survey",
  profile: "profile",
  relationships: "relationships",
  frame: "frame",
  facts: "facts",
  chronology: "order",
  derive: "derive",
  speech: "speech",
  looks: "look.draft",
};

/** What each stage is doing, in the author's words. */
export const STAGE_WORDS: Record<StageName, { doing: string; says: string }> = {
  survey: { doing: "Finding the people, places, groups and things", says: "Who and what your book names, under every name it uses for them." },
  profile: { doing: "Learning how the book sounds", says: "Its sentences, its words and how its people talk, so stories can sound like it." },
  relationships: { doing: "Reading how people feel about each other", says: "Chapter by chapter: each moment between two people." },
  frame: { doing: "Learning how this book's world works", says: "The kinds of connection it has between people and places, and its rules." },
  facts: { doing: "Reading what happens and who knows what", says: "Each event, what is true when, and who learns what." },
  chronology: { doing: "Putting events in story order", says: "One timeline for what happens, even where the book tells it out of order." },
  derive: { doing: "Writing up the main people and places, ways in and unsettled matters", says: "A page for each: what they want, how they speak, where they stand; where a reader's own character can enter; what is still open." },
  speech: { doing: "Checking how people speak", says: "A few exact, checked lines from the book, when it is clear who is speaking." },
  looks: { doing: "Drafting three looks for the page", says: "Three ways stories in this world could look to readers." },
};
