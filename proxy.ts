import { NextResponse, type NextRequest } from "next/server";

/**
 * Bringing a book in and watching it be read are the author's, behind WORLD_EDITING=on. The pages check the switch too, but a
 * page that has begun to stream cannot change its status, so without editing these answer 404 here, read per request.
 */
export function proxy(request: NextRequest) {
  if (process.env.WORLD_EDITING === "on") return NextResponse.next();
  return NextResponse.rewrite(new URL("/not-found", request.url), { status: 404 });
}

export const config = { matcher: ["/worlds/new", "/worlds/new/:path*", "/worlds/reading/:path*"] };
