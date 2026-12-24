/** Remove Markdown emphasis markers before comparing prose copied by a model. */
export function proseForExactMatch(text: string): string {
  return text.replace(/[*_]/g, "");
}
