// The length a playbook wants of a chapter: one place for the director (briefFor), the writer's prompt and the grader.

export interface WordRange {
  min: number;
  max: number;
}

/** The words wanted of a chapter of this playbook: its range for an ordinary chapter, or for the chapter that ends the story. */
export function wordRange(playbook: { prose: { words: { chapter: readonly [number, number]; final: readonly [number, number] } } }, final: boolean): WordRange {
  const [min, max] = final ? playbook.prose.words.final : playbook.prose.words.chapter;
  return { min, max };
}

/** The middle of a range, which Brief.targetWords holds. */
export const midWords = (r: WordRange) => Math.round((r.min + r.max) / 2);
