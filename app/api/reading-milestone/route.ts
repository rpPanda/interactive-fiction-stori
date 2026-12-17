import { parseReadingMilestone, type ReadingMilestoneInput } from "@/src/story/milestones";
import { recordOwnedReadingMilestone } from "@/app/t/[slug]/read/record-milestone";

const MAX_BODY_BYTES = 512;
const CLIENT_KINDS = new Set(["page_seen", "finished", "feedback"]);

function noContent() {
  return new Response(null, { status: 204 });
}

function originOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

function allowedOrigins(request: Request): Set<string> {
  const configured = [
    process.env.BETTER_AUTH_URL,
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((item) => item.trim()),
  ];
  return new Set(
    [new URL(request.url).origin, ...configured]
      .map((value) => originOf(value))
      .filter((value): value is string => value !== null),
  );
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

export async function POST(request: Request): Promise<Response> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return new Response(null, { status: 400 });

  const bytes = await readBoundedBody(request);
  if (!bytes) return new Response(null, { status: 400 });

  const origin = request.headers.get("origin");
  if (!origin || !allowedOrigins(request).has(origin)) return new Response(null, { status: 403 });

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    return new Response(null, { status: 400 });
  }

  const milestone = parseReadingMilestone(input);
  if (asksForFeedback(input)) return answerFeedback(milestone);
  if (!milestone || !CLIENT_KINDS.has(milestone.kind)) return noContent();

  try {
    await recordOwnedReadingMilestone(milestone);
  } catch {
    // Measurement is best-effort and must not expose whether the story exists or who owns it.
  }
  return noContent();
}

function asksForFeedback(input: unknown): boolean {
  return typeof input === "object" && input !== null && (input as { kind?: unknown }).kind === "feedback";
}

/**
 * A reader's answer is 204 only once it is stored. Every refusal (an answer that cannot be read, a missing story, another reader's, one
 * not finished) is the same empty 404, so the response never shows whether a story exists. A storage failure is a retryable 503.
 */
async function answerFeedback(milestone: ReadingMilestoneInput | null): Promise<Response> {
  const refused = () => new Response(null, { status: 404 });
  if (!milestone) return refused();
  try {
    return (await recordOwnedReadingMilestone(milestone)) ? noContent() : refused();
  } catch {
    return new Response(null, { status: 503 });
  }
}
