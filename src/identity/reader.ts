// Stub of the login work's seam; replaced by it at merge.
import { cookies } from "next/headers";

export interface Reader {
  id: string;
  kind: "anonymous" | "user";
  isOwner: boolean;
  canBuildOnSiteKeys: boolean;
}

const READER_COOKIE = "eoo_reader";
const READER_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export async function currentReader(options: { create?: boolean } = {}): Promise<Reader | null> {
  const jar = await cookies();
  const existing = jar.get(READER_COOKIE)?.value;
  if (existing && /^anon_[A-Za-z0-9_-]{20,60}$/.test(existing)) {
    return { id: existing, kind: "anonymous", isOwner: false, canBuildOnSiteKeys: false };
  }
  if (!options.create) return null;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const id = `anon_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  jar.set(READER_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: READER_MAX_AGE_SECONDS,
  });
  return { id, kind: "anonymous", isOwner: false, canBuildOnSiteKeys: false };
}
