/**
 * Chapter numbers an author may opt in to for private memory illustrations.
 * The caller must derive `styleKinds` and `serverEnabled` on the server.
 */
export function selectedIllustrationChapterNumbers(
  plannedChapters: number,
  styleKinds: readonly string[],
  serverEnabled: boolean,
): number[] {
  if (!serverEnabled || !styleKinds.includes("memory") || !Number.isInteger(plannedChapters) || plannedChapters < 2) return [];
  return Array.from({ length: plannedChapters - 1 }, (_, index) => index + 1);
}
