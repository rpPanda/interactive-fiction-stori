// The Worker entry (wrangler.jsonc "main"): OpenNext's generated worker, plus what this app needs around it.
// Only the parts of the Workers API used here are typed, so @cloudflare/workers-types stays out of the app's global types.
import openNext from "../.open-next/worker.js";
import { handleImageRequest } from "../.open-next/cloudflare/images.js";
import { runWithCloudflareRequestContext } from "../.open-next/cloudflare/init.js";
import { createDb } from "@/src/db";
import { applyPrivacyRetention } from "@/src/privacy/retention";
import { purgeQueuedMemoryArtFiles } from "@/src/art/memory-store";
import type { CloudflareBindings } from "@/src/cloudflare/env";
import { reconcileWork } from "@/src/work/reconcile";

type Env = OpenNextEnv & CloudflareBindings;
interface Context {
  waitUntil(promise: Promise<unknown>): void;
}
interface QueueMessage {
  body: unknown;
  ack(): void;
  retry(): void;
}
interface QueueBatch {
  messages: readonly QueueMessage[];
}

// Generated plates and versioned public story art need the Worker route as image origin, not static ASSETS.
const DRAWN_PLATE = /^\/plates\/[^/?#]+\/[^/?#]+\.webp(\?[^#]*)?$/;
const STORY_ART = /^\/story-art\/v[1-9]\d*\/[a-z0-9-]+\.webp$/;
// What Next's optimizer sends for an image whose origin sets no lifetime (minimumCacheTTL, 4 hours).
const PLATE_CACHE_CONTROL = "public, max-age=14400, must-revalidate";

// Vars and secrets from wrangler.jsonc (BETTER_AUTH_*, SIGNUP, SITE_SIGNIN_REQUIRED, GOOGLE_*, ...) reach process.env by OpenNext's
// init on the first request; only the Hyperdrive binding is an object, so only it is copied here.
// The pool never reuses a connection across requests (src/db), and Hyperdrive does the pooling.
function pointAtHyperdrive(env: Env) {
  process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
}

/**
 * OpenNext's image handler reads local images from static assets only; a generated plate or story-art picture comes from an app
 * route, so its bytes are fetched through this worker (with the visitor's cookie) and handed to the handler as if they were an
 * asset. A picture that cannot be resized is sent as it is.
 */
async function optimizePlate(request: Request, env: Env, ctx: Context): Promise<Response> {
  const url = new URL(request.url);
  let original: { bytes: ArrayBuffer; headers: Headers } | undefined;
  const assets = {
    async fetch(target: URL | Request) {
      const cookie = request.headers.get("cookie");
      const response = await worker.fetch(new Request(target, cookie ? { headers: { cookie } } : undefined), env, ctx);
      if (!response.ok) return response;
      original = { bytes: await response.arrayBuffer(), headers: response.headers };
      return new Response(original.bytes, { headers: { "content-type": "image/webp" } });
    },
  };
  let response: Response;
  try {
    // The handler relies on globals the generated worker sets up on its first request.
    response = await runWithCloudflareRequestContext(request, env, ctx, () =>
      handleImageRequest(url, request.headers, { ...env, ASSETS: assets }),
    );
  } catch (error) {
    if (!original) throw error;
    console.error("plate resize failed:", error);
    response = new Response(original.bytes, { headers: { "content-type": "image/webp", vary: "Accept" } });
  }
  if (response.ok && !response.headers.has("cache-control")) response.headers.set("cache-control", PLATE_CACHE_CONTROL);
  return response;
}

// The crons in wrangler.jsonc: the weekly retention keeps its own schedule, and the recovery tick runs more often. Any other cron does nothing.
const RETENTION_CRON = "0 7 * * mon";
const RECOVERY_CRON = "*/10 * * * *";

/** The weekly privacy retention, in one transaction. A failure is rethrown so the run is reported; only aggregate counts and a generic failure line are logged. */
async function retention(env: Env): Promise<void> {
  pointAtHyperdrive(env);
  const db = createDb();
  try {
    console.log("privacy retention", await applyPrivacyRetention(db));
  } catch (error) {
    console.error("privacy retention failed");
    throw error;
  } finally {
    await db.destroy();
  }
}

/**
 * Sends the work that a lost queue message or a closed browser left owed (src/work/reconcile.ts). It runs inside OpenNext's
 * request context, which copies the Worker's vars and secrets into process.env: the budget and the saved keys read them there,
 * and a tick may be the first thing this isolate runs.
 */
async function recover(env: Env, ctx: Context): Promise<void> {
  pointAtHyperdrive(env);
  const queue = env.WORK;
  if (!queue) throw new Error("the work queue is not bound");
  await runWithCloudflareRequestContext(new Request("https://ifstori.internal/internal/reconcile"), env, ctx, async () => {
    const db = createDb();
    let workRecoveryFailed = false;
    let workRecoveryError: unknown;
    try {
      try {
        console.log("work recovery", await reconcileWork(db, queue));
      } catch (error) {
        console.error("work recovery failed");
        workRecoveryFailed = true;
        workRecoveryError = error;
      }
      try {
        console.log("private memory art cleanup", await purgeQueuedMemoryArtFiles(db));
      } catch {
        console.error("private memory art cleanup failed");
      }
    } finally {
      await db.destroy();
    }
    if (workRecoveryFailed) throw workRecoveryError;
    return new Response(null, { status: 204 });
  });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    pointAtHyperdrive(env);
    const url = new URL(request.url);
    // The session cookie is Secure, so the site is only used over https.
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if ((url.protocol === "http:" && !local) || url.hostname.startsWith("www.")) {
      url.protocol = "https:";
      if (url.hostname.startsWith("www.")) url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === "/_next/image") {
      const sources = url.searchParams.getAll("url");
      if (sources.length === 1 && (DRAWN_PLATE.test(sources[0]) || STORY_ART.test(sources[0]))) return optimizePlate(request, env, ctx);
    }
    return openNext.fetch(request, env, ctx);
  },

  // The queue (wrangler.jsonc) carries long work; the app's internal route does it, so it runs under the same runtime as a page.
  async queue(batch: QueueBatch, env: Env, ctx: Context): Promise<void> {
    pointAtHyperdrive(env);
    for (const message of batch.messages) {
      try {
        const response = await worker.fetch(
          new Request("https://ifstori.internal/internal/work", {
            method: "POST",
            headers: { "content-type": "application/json", "x-work-secret": env.WORK_SECRET },
            body: JSON.stringify(message.body),
          }),
          env,
          ctx,
        );
        await response.body?.cancel();
        if (response.ok) message.ack();
        else {
          console.error(`work answered ${response.status}`);
          message.retry();
        }
      } catch (error) {
        console.error("work failed:", error);
        message.retry();
      }
    }
  },

  // Each cron runs only its own work (wrangler.jsonc "triggers"), so the retention never runs on the recovery tick.
  async scheduled(controller: { cron: string }, env: Env, ctx: Context): Promise<void> {
    if (controller.cron === RETENTION_CRON) return retention(env);
    if (controller.cron === RECOVERY_CRON) return recover(env, ctx);
  },
};

export default worker;
