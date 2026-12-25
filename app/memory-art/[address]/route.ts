import { readMemoryArtForReader } from "@/src/art/memory-read";
import { storyDb } from "@/src/story/service";

const PRIVATE = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export async function GET(_request: Request, { params }: RouteContext<"/memory-art/[address]">) {
  const { address } = await params;
  try {
    const pictures = await readMemoryArtForReader(storyDb(), address);
    if (!pictures) return new Response(null, { status: 404, headers: PRIVATE });
    return Response.json(pictures, { headers: PRIVATE });
  } catch {
    return new Response(null, { status: 503, headers: PRIVATE });
  }
}
