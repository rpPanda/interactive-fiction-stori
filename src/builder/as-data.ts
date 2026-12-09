/**
 * Marks text from a manuscript, or derived from one, as data for a prompt: no tag, opening or closing, survives in it,
 * so it can neither close the block it is sent in nor open another. Ordinary angle brackets are left as they are.
 */
export const asData = (text: string) => text.replace(/<(?=\s*\/?\s*[a-z_])/gi, "\u2039");
