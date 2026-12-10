import { createHash, timingSafeEqual } from "node:crypto";
import { cloudflareEnv } from "@/src/cloudflare/env";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Whether the request carries the Worker's shared secret (WORK_SECRET): false off Cloudflare and when no secret is configured. */
export function holdsWorkSecret(request: Request): boolean {
  const secret = cloudflareEnv()?.WORK_SECRET;
  const given = request.headers.get("x-work-secret");
  return Boolean(secret && given && timingSafeEqual(digest(given), digest(secret)));
}
