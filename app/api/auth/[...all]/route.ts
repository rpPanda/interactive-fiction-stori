import { sql } from "kysely";
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth, getAuthDatabase, type Auth } from "@/src/auth/server";
import { passwordResetCallbackURL, passwordResetConfigured } from "@/src/auth/mail";
import type { Db } from "@/src/db";

const AUTH_PREFIX = "/api/auth";
const RESET_REQUEST_MESSAGE = "If there’s an account for that address, we’ll send a reset link.";
const PREVIEW_WINDOW_MS = 60_000;
const PREVIEW_LIMIT = 100;
const PREVIEW_PRUNE_MS = 600_000;
const MAX_RESET_BODY_BYTES = 16 * 1024;
const MAX_RESET_TOKEN_LENGTH = 512;

function jsonError(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ message }, { status, headers });
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_RESET_BODY_BYTES) return null;

  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESET_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function sanitizedRequest(request: Request, url: URL, body?: Record<string, unknown>): Request {
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("transfer-encoding");
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(url, {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function consumePreviewLimit(db: Db, ip: string): Promise<boolean> {
  const now = Date.now();
  const key = `password-reset-preview:${ip}`;
  const windowStart = now - PREVIEW_WINDOW_MS;
  const { rows } = await sql<{ allowed: boolean }>`
    WITH consumed AS (
      INSERT INTO auth_rate_limit (id, key, count, last_request)
      VALUES (${crypto.randomUUID()}, ${key}, 1, ${now})
      ON CONFLICT (key) DO UPDATE
      SET
        count = CASE WHEN auth_rate_limit.last_request <= ${windowStart} THEN 1 ELSE auth_rate_limit.count + 1 END,
        last_request = ${now}
      WHERE auth_rate_limit.last_request <= ${windowStart} OR auth_rate_limit.count < ${PREVIEW_LIMIT}
      RETURNING 1
    ), pruned AS (
      DELETE FROM auth_rate_limit
      WHERE key LIKE ${"password-reset-preview:%"}
        AND last_request < ${now - PREVIEW_PRUNE_MS}
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM consumed) AS allowed
  `.execute(db);
  return rows[0]?.allowed === true;
}

async function withGenericResetMessage(response: Response): Promise<Response> {
  if (response.status !== 200) return response;
  const payload = (await response.clone().json().catch(() => null)) as { status?: unknown } | null;
  if (payload?.status !== true) return response;

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ status: true, message: RESET_REQUEST_MESSAGE }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Keep reset inputs on Better Auth's native endpoints, but pin every redirect field at the HTTP boundary. */
export async function handleAuthRequest(
  request: Request,
  auth: Auth = getAuth(),
  db: Db = getAuthDatabase(),
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${AUTH_PREFIX}/`)) return auth.handler(request);

  const path = url.pathname.slice(AUTH_PREFIX.length).replace(/\/+$/, "") || "/";
  const previewPath = /^\/reset-password\/([^/]+)$/.exec(path);
  const safeURL = new URL(url);
  safeURL.pathname = `${AUTH_PREFIX}${path}`;
  if (!passwordResetConfigured()) {
    if (
      (request.method === "POST" && (path === "/request-password-reset" || path === "/reset-password")) ||
      (request.method === "GET" && previewPath)
    ) {
      return jsonError(404, "Password reset is unavailable.");
    }
    return auth.handler(request);
  }

  const callbackURL = passwordResetCallbackURL();
  if (!callbackURL) return jsonError(503, "Unable to process this request.");

  if (request.method === "GET" && previewPath) {
    if (previewPath[1].length > MAX_RESET_TOKEN_LENGTH) return jsonError(400, "Invalid request.");
    const ipHeader = process.env.BETTER_AUTH_IP_HEADER;
    const ip = ipHeader ? request.headers.get(ipHeader)?.trim() : undefined;
    if (!ip || ip.length > 128) return jsonError(400, "Unable to verify this request.");
    try {
      if (!(await consumePreviewLimit(db, ip))) {
        return jsonError(429, "Too many attempts. Wait a minute and try again.", { "retry-after": "60" });
      }
    } catch {
      return jsonError(503, "Unable to process this request.");
    }

    safeURL.search = "";
    safeURL.searchParams.set("callbackURL", callbackURL);
    return auth.handler(sanitizedRequest(request, safeURL));
  }

  if (request.method !== "POST" || (path !== "/request-password-reset" && path !== "/reset-password")) {
    return auth.handler(request);
  }

  const body = await readJsonObject(request);
  if (!body) return jsonError(400, "Invalid request.");
  if (path === "/request-password-reset") {
    safeURL.search = "";
    const response = await auth.handler(sanitizedRequest(request, safeURL, { email: body.email, redirectTo: callbackURL }));
    return withGenericResetMessage(response);
  }

  const queryTokens = safeURL.searchParams.getAll("token");
  if (queryTokens.length > 1 || queryTokens.some((token) => token.length > MAX_RESET_TOKEN_LENGTH)) {
    return jsonError(400, "Invalid request.");
  }
  safeURL.search = "";
  if (queryTokens.length === 1) safeURL.searchParams.set("token", queryTokens[0]);

  const safeBody: Record<string, unknown> = { newPassword: body.newPassword };
  if (Object.prototype.hasOwnProperty.call(body, "token")) {
    if (typeof body.token === "string" && body.token.length > MAX_RESET_TOKEN_LENGTH) return jsonError(400, "Invalid request.");
    safeBody.token = body.token;
  }
  return auth.handler(sanitizedRequest(request, safeURL, safeBody));
}

// getAuth builds on first request, so a build that never serves this route needs no secret.
const handler = (request: Request) => handleAuthRequest(request);

export const { GET, POST } = toNextJsHandler(handler);
