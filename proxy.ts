import { NextResponse, type NextRequest } from "next/server";
import { hasSignedSession } from "@/src/auth/cookie-gate";
import { DEV_SECRET } from "@/src/auth/dev-secret";
import { safeNext } from "@/src/auth/safe-next";
import { siteSigninRequired } from "@/src/auth/site";

/**
 * Two things happen here, both read per request.
 *
 * Bringing a book in and watching it be read are the author's, behind WORLD_EDITING=on. The pages check the switch too, but a
 * page that has begun to stream cannot change its status, so without editing these answer 404 here.
 *
 * With SITE_SIGNIN_REQUIRED=on, every request but the sign-in pages, the invitation page, the auth API and the deploy branch's worker-to-worker
 * /internal routes needs a session cookie carrying Better Auth's genuine signature (src/auth/cookie-gate.ts, Web Crypto
 * only). The signature is all that is checked: a session revoked on the server, say by a password change elsewhere, still
 * passes this gate until its cookie expires. Every author page, server action and account page does the full database
 * session check itself, and authorization of any one world, book or build is src/auth/access.ts, in the page or action.
 *
 * Four kinds of page a visitor with no real session may read, by GET or HEAD only: the front page, "/", which shows them what
 * ifstori is (app/page.tsx checks the full session); a title's back cover, "/t/<slug>"; and its prepared first chapter,
 * "/t/<slug>/first". Those two pages show such a visitor only what previewOf lets them read, and send anyone else to sign in, so a
 * missing title and one that is not theirs get the same answer. A finished edition at exactly "/e/<publicId>" is also admitted;
 * its page checks the full session and a separate owner consent in the database. Nothing admitted here begins, writes or generates a story.
 * The cover path, "/t/<slug>/cover.png", admits public sample pictures; its "?edition=<storyId>" variant is an owner-only card,
 * and the handler returns 404 to everyone else.
 * "/robots.txt" and "/sitemap.xml" are admitted by GET or HEAD too; each lists only what PUBLIC_DISCOVERY allows (src/story/discovery.ts).
 * The privacy notice at exactly "/privacy" is admitted by GET or HEAD too.
 *
 * This file must import nothing that touches pg, kysely, Better Auth or src/db. On Cloudflare Workers (OpenNext) such an
 * import makes the bundled proxy an async module, and OpenNext's middleware handler then fails every request with
 * "Promise.prototype.then called on incompatible receiver". tests/auth-gate.test.ts scans the imports to keep it so.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.WORLD_EDITING !== "on" && isAuthorOnly(pathname)) {
    return NextResponse.rewrite(new URL("/not-found", request.url), { status: 404 });
  }

  if (siteSigninRequired() && !isOpen(pathname) && !isPublicRead(request) && !isPublicEditionRead(request) && !isDiscoveryFile(request) && !isPrivacyNotice(request) && !(await hasSession(request))) {
    // A server action or any write cannot follow a redirect to a page; a page request is sent to sign in and back.
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse("Sign in to do this.", { status: 401 });
    const here = new URL(request.nextUrl);
    here.searchParams.delete("_rsc");
    const to = request.nextUrl.clone();
    to.pathname = "/sign-in";
    to.search = `?next=${encodeURIComponent(safeNext(here.pathname + here.search))}`;
    return NextResponse.redirect(to);
  }

  const response = NextResponse.next();
  if (isPublicEditionRead(request)) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

const isAuthorOnly = (pathname: string) => ["/worlds/new", "/worlds/reading"].some((path) => pathname === path || pathname.startsWith(`${path}/`));

const OPEN = ["/sign-in", "/sign-up", "/invite", "/api/auth", "/internal"];

/** The pages that sign a person in, the invitation page (it says whom the link is for before they have an account), the auth API, and the worker route that carries its own secret. */
const isOpen = (pathname: string) => OPEN.some((open) => pathname === open || pathname.startsWith(`${open}/`));

/** The pages a visitor with no real session may read: the front page, a title's back cover and its prepared first chapter. Only GET and HEAD; the rest of /t, and every write, stays gated. */
const isPublicRead = (request: NextRequest) => (request.method === "GET" || request.method === "HEAD") && PUBLIC_READ.test(request.nextUrl.pathname);
const PUBLIC_READ = /^(?:\/|\/t\/[^/]+(?:\/first|\/cover\.png)?)$/;

/** A route-shaped exception only; the page rejects malformed and unknown addresses without revealing their status. */
const isPublicEditionRead = (request: NextRequest) =>
  (request.method === "GET" || request.method === "HEAD") && /^\/e\/[^/]+$/.test(request.nextUrl.pathname);

/** The two files a search engine reads first, at exactly these paths and by GET or HEAD only: no prefix and no wildcard. */
const isDiscoveryFile = (request: NextRequest) =>
  (request.method === "GET" || request.method === "HEAD") && DISCOVERY_FILES.includes(request.nextUrl.pathname);
const DISCOVERY_FILES = ["/robots.txt", "/sitemap.xml"];

/** The privacy notice, at exactly this path and by GET or HEAD only. */
const isPrivacyNotice = (request: NextRequest) => (request.method === "GET" || request.method === "HEAD") && request.nextUrl.pathname === "/privacy";

/** Production has no fallback secret: without BETTER_AUTH_SECRET nobody passes. */
function hasSession(request: NextRequest): Promise<boolean> {
  const secret = process.env.NODE_ENV === "production" ? process.env.BETTER_AUTH_SECRET : process.env.BETTER_AUTH_SECRET || DEV_SECRET;
  return hasSignedSession(request.cookies.getAll(), secret);
}

export const config = {
  // Everything but the build's own files and the public ones (fonts, covers, story art, the icons, the logo; the sign-in page needs them).
  // Plates are left out too: the image optimizer fetches them itself, with none of the visitor's cookies, so a gated plate would
  // never load. The plates route checks the world's rating itself.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon\\.png|logo\\.svg|fonts/|covers/|story-art/|plates/).*)"],
};
