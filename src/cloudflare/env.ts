// The Worker's bindings, when this code runs on Cloudflare (see wrangler.jsonc). Under next dev, next start, tests and
// scripts there are none, and callers keep their local behaviour.
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Only the parts of the Cloudflare types this app uses, so the Workers type package is not needed. */
export interface WorkQueue {
  send(body: unknown): Promise<void>;
}
export interface R2ObjectHead {
  size: number;
  uploaded: Date;
  etag: string;
  customMetadata?: Record<string, string>;
}
export interface R2ObjectBody extends R2ObjectHead {
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export interface EmailBinding {
  send(message: { to: string; from: string; subject: string; html?: string; text?: string }): Promise<{ messageId: string }>;
}
export interface R2Bucket {
  head(key: string): Promise<R2ObjectHead | null>;
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}
export interface CloudflareBindings {
  /** Long work (story writing, planning) sent to the queue consumer. */
  WORK?: WorkQueue;
  /** Drawn place pictures (src/plates). */
  PLATES?: R2Bucket;
  /** Cloudflare Email Service. */
  EMAIL?: EmailBinding;
  /** Shared secret the queue consumer presents to the internal work route. */
  WORK_SECRET?: string;
}

/** The bindings when running on Cloudflare inside a request (or queue) context; null anywhere else. */
export function cloudflareEnv(): CloudflareBindings | null {
  try {
    return getCloudflareContext().env as CloudflareBindings;
  } catch {
    return null;
  }
}
