const MARKER = "[redacted key]";

// Shapes of the keys the providers issue (sk-…, sk-ant-…, sk-proj-…, oc_sk_…) and Authorization bearer tokens.
const KEY_SHAPES = [/\bsk-[A-Za-z0-9_*-]{4,}/g, /\boc_sk_[A-Za-z0-9_*-]{4,}/g, /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi];

/** An error's message, safe to log: any key shaped text (and the exact key, if given) replaced. Never the stack or the error object. */
export const safeMessage = (e: unknown, key?: string): string => redactSecrets(e instanceof Error ? e.message : String(e), key);

/** Text safe to store or show: the exact key, if given, and anything shaped like a provider key are replaced by a marker. */
export function redactSecrets(text: string, key?: string): string {
  let out = key && key.length >= 8 ? text.split(key).join(MARKER) : text;
  for (const shape of KEY_SHAPES) out = out.replace(shape, MARKER);
  return out;
}
