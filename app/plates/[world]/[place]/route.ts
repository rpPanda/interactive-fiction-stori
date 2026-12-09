import { readFile } from "node:fs/promises";
import { plateFile } from "@/src/plates/files";

const NAME = /^(.+)\.webp$/;

/** A drawn place picture (src/plates). Only the exact `<world id>/<place id>.webp` of a picture that exists is served. */
export async function GET(_request: Request, { params }: RouteContext<"/plates/[world]/[place]">) {
  const { world, place } = await params;
  const key = NAME.exec(place)?.[1];
  const file = key ? plateFile(world, key) : null;
  const bytes = file ? await readFile(file).catch(() => null) : null;
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
