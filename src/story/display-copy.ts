import { PROTAGONIST } from "./terms";

/** Legacy plans can lack a name; this changes display copy only, not the story or its plan. */
export const displayCopy = (text: string) =>
  text.replaceAll(PROTAGONIST, (match, offset: number) =>
    offset === 0 || /[.!?]\s+$/.test(text.slice(0, offset)) ? "The protagonist" : "the protagonist",
  );
