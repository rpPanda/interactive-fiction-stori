const MIN_WORDS = 8;
export const MAX_SPEECH_SAMPLE_WORDS = 120;
const MAX_SPEECH_SAMPLE_CHARS = 800;
export const SPEECH_SAMPLES_SHEET_TEXT = "Checked speech samples.";

const count = (text: string, mark: string) => text.split(mark).length - 1;

/** Accept only one complete, standalone quoted paragraph; the paragraph itself is the sample stored by address. */
export function isCheckedSpeechSample(text: string): boolean {
  if (!text || text.length > MAX_SPEECH_SAMPLE_CHARS || text !== text.trim()) return false;
  const words = text.split(/\s+/u).length;
  if (words < MIN_WORDS || words > MAX_SPEECH_SAMPLE_WORDS) return false;

  const pairs = [
    ["“", "”"],
    ["„", "“"],
    ["«", "»"],
    ["「", "」"],
    ["『", "』"],
    ["‘", "’"],
    ['"', '"'],
  ] as const;
  return pairs.some(([open, close]) => {
    if (!text.startsWith(open) || !text.endsWith(close)) return false;
    return open === close ? count(text, open) === 2 : count(text, open) === 1;
  });
}
