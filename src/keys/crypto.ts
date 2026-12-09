// Sealing a reader's model key at rest. Server code only; Web Crypto, so it runs in Node and in Workers.
// Nothing here logs, and no error message carries key material.

const KEY_BYTES = 32;
const IV_BYTES = 12;
const MIN_KEY_LENGTH = 12;
const MAX_KEY_LENGTH = 256;
// Longest first, so "sk-proj-" is not shown as "sk-".
const KNOWN_PREFIXES = ["sk-proj-", "sk-ant-", "oc_sk_", "sk-"];

type Bytes = Uint8Array<ArrayBuffer>;

export interface SealedKey {
  ciphertext: Bytes;
  iv: Bytes;
  kid: string;
}

/** A stored key that cannot be opened: sealed under another master key, for another reader or provider, or damaged. */
export class KeyUnreadable extends Error {
  constructor() {
    super("The stored key cannot be read.");
    this.name = "KeyUnreadable";
  }
}

const encoder = new TextEncoder();

/** The master key's 32 bytes from the environment, or null when the server has none or it is not 32 bytes of base64. Read per call. */
function masterKeyBytes(): Bytes | null {
  const encoded = process.env.KEY_ENCRYPTION_KEY?.trim();
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  try {
    const raw = atob(encoded);
    if (raw.length !== KEY_BYTES) return null;
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

const hex = (bytes: Bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Whether this server can save and open keys. */
export const keysEnabled = () => masterKeyBytes() !== null;

/** Which master key is in use: the first 16 hex characters of its SHA-256; null when keys are not enabled. */
export async function masterKid(): Promise<string | null> {
  const raw = masterKeyBytes();
  if (!raw) return null;
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", raw))).slice(0, 16);
}

async function aesKey(raw: Bytes, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [usage]);
}

/** What ties a ciphertext to its row: moved to another reader or provider, it no longer opens. */
export const keyAad = (readerId: string, provider: string) => `${readerId}\n${provider}`;

export async function encryptKey(plain: string, aad: string): Promise<SealedKey> {
  const raw = masterKeyBytes();
  const kid = await masterKid();
  if (!raw || !kid) throw new Error("keys cannot be saved on this server");
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    await aesKey(raw, "encrypt"),
    encoder.encode(plain),
  );
  return { ciphertext: new Uint8Array(sealed), iv, kid };
}

export async function decryptKey(sealed: SealedKey, aad: string): Promise<string> {
  const raw = masterKeyBytes();
  if (!raw || (await masterKid()) !== sealed.kid) throw new KeyUnreadable();
  try {
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.iv, additionalData: encoder.encode(aad) },
      await aesKey(raw, "decrypt"),
      sealed.ciphertext,
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new KeyUnreadable();
  }
}

/** The key as typed, trimmed, when it could be a key at all (printable ASCII, no spaces, 12 to 256 characters); else null. */
export function validKeyShape(_provider: string, key: string): string | null {
  const trimmed = key.trim();
  if (trimmed.length < MIN_KEY_LENGTH || trimmed.length > MAX_KEY_LENGTH) return null;
  return /^[\x21-\x7e]+$/.test(trimmed) ? trimmed : null;
}

/** What the reader is shown to recognise a key: a known prefix, "…", the last four characters. Refuses what could not be a key. */
export function maskKey(plain: string): string {
  if (plain.length < MIN_KEY_LENGTH || /[\s\u0000-\u001f\u007f]/.test(plain)) throw new Error("not a key that can be shown");
  const prefix = KNOWN_PREFIXES.find((known) => plain.startsWith(known)) ?? "";
  return `${prefix}…${plain.slice(-4)}`;
}
