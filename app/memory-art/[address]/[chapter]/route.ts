import { readMemoryArtImage } from "@/src/art/memory-read";
import { storyDb } from "@/src/story/service";

const PRIVATE = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export async function GET(_request: Request, { params }: RouteContext<"/memory-art/[address]/[chapter]">) {
  const { address, chapter: rawChapter } = await params;
  if (!/^[1-9]\d*$/.test(rawChapter) || !Number.isSafeInteger(Number(rawChapter))) {
    return new Response(null, { status: 404, headers: PRIVATE });
  }
  try {
    const bytes = await readMemoryArtImage(storyDb(), address, Number(rawChapter));
    if (!bytes?.length) return new Response(null, { status: 404, headers: PRIVATE });
    return new Response(new Uint8Array(bytes), {
      headers: { ...PRIVATE, "content-type": "image/webp" },
    });
  } catch {
    return new Response(null, { status: 503, headers: PRIVATE });
  }
}
