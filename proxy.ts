import { NextResponse, type NextRequest } from "next/server";
import { gatePassphrase, PASS_COOKIE, validPass } from "@/src/gate";

const isAuthorPath = (path: string) => path === "/worlds/new" || path.startsWith("/worlds/new/") || path.startsWith("/worlds/reading/");

/**
 * Two rules, both read per request. Bringing a book in and watching it be read are the author's, behind WORLD_EDITING=on: the
 * pages check the switch too, but a page that has begun to stream cannot change its status, so without editing these answer 404
 * here. And where the server has SITE_PASSPHRASE the whole site sits behind it until there are accounts: a page request without
 * the cookie is sent to /enter, and anything else (a server action is a POST) is refused.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const passphrase = gatePassphrase();
  // The entry page is only there while the gate is up; like the author's pages, it answers 404 here as a streaming page cannot.
  if ((isAuthorPath(pathname) && process.env.WORLD_EDITING !== "on") || (pathname === "/enter" && !passphrase)) {
    return NextResponse.rewrite(new URL("/not-found", request.url), { status: 404 });
  }
  if (!passphrase) return NextResponse.next();
  // /internal/work checks its own secret.
  if (pathname === "/enter" || pathname === "/internal/work") return NextResponse.next();
  if (await validPass(request.cookies.get(PASS_COOKIE)?.value)) return NextResponse.next();
  if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse("Enter the passphrase first.", { status: 401 });
  const enter = new URL("/enter", request.url);
  enter.searchParams.set("next", pathname + search);
  return NextResponse.redirect(enter);
}

// Everything but the build's own files and the public ones (fonts, covers, the icons, the logo). Plates are here too: the image
// optimizer fetches them itself, with none of the visitor's cookies, so a gated plate would never load.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon\\.png|logo\\.svg|fonts/|covers/|plates/).*)"],
};
