/** Book text, reader input and model output are untrusted: they cannot open or close a tag in a prompt. */
export const asData = (text: string) => text.replace(/</g, "‹").replace(/>/g, "›");
