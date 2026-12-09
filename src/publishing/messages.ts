// Words readers and authors see about a world's visibility. No imports: pages, actions and client components all use them.
export const WORLD_CLOSED = "This world has been closed by its author.";
export const NOT_READY_FOR_STORY = "This world is not ready for a story yet.";
export const TAKEN_DOWN = "Taken down after a report. It can’t be opened to readers until it is restored.";
export const MARK_READY_FIRST = "Mark it ready first.";

/** The three choices of who can read a world, as the author sees them. */
export const WHO_CAN_READ = [
  { value: "private", label: "Only you, to try it yourself", note: "Nobody else can find it or begin a story. You can begin a story in it straight away." },
  { value: "unlisted", label: "People you send a link to", note: "Anyone with the link can begin. It isn’t listed anywhere." },
  { value: "public", label: "Everyone on Edition of One", note: "Listed on the front page for every reader." },
] as const;
