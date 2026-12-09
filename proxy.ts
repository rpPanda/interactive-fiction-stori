import { NextResponse, type NextRequest } from "next/server";
import { getAuth } from "@/src/auth/server";
import { safeNext } from "@/src/auth/safe-next";
import { siteSigninRequired } from "@/src/auth/site";

/**
 * Two things happen here, both read per request.
 *
 * Bringing a book in and watching it be read are the author's, behind WORLD_EDITING=on. The pages check the switch too, but a
 * page that has begun to stream cannot change its status, so without editing these answer 404 here.
 *
 * With SITE_SIGNIN_REQUIRED=on, every request but the sign-in pages, the auth API and the deploy branch's worker-to-worker
 * /internal routes needs a valid session. The proxy runs on Node (Next 16's default, not the edge runtime), so it asks Better
 * Auth, which looks the session up in the database; a cookie that is merely present is not enough. Authorization of any
 * one world, book or build is not done here: that is src/auth/access.ts, in the page or action itself.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.WORLD_EDITING !== "on" && isAuthorOnly(pathname)) {
    return NextResponse.rewrite(new URL("/not-found", request.url), { status: 404 });
  }

  if (siteSigninRequired() && !isOpen(pathname) && !(await hasSession(request))) {
    // A server action or any write cannot follow a redirect to a page; a page request is sent to sign in and back.
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse("Sign in to do this.", { status: 401 });
    const here = new URL(request.nextUrl);
    here.searchParams.delete("_rsc");
    const to = request.nextUrl.clone();
    to.pathname = "/sign-in";
    to.search = `?next=${encodeURIComponent(safeNext(here.pathname + here.search))}`;
    return NextResponse.redirect(to);
  }

  return NextResponse.next();
}

const isAuthorOnly = (pathname: string) => ["/worlds/new", "/worlds/reading"].some((path) => pathname === path || pathname.startsWith(`${path}/`));

const OPEN = ["/sign-in", "/sign-up", "/api/auth", "/internal"];

/** The pages that sign a person in, the auth API, and the worker route that carries its own secret. */
const isOpen = (pathname: string) => OPEN.some((open) => pathname === open || pathname.startsWith(`${open}/`));

/** No cookie, no lookup. With one, the session must exist, be unexpired and belong to a user. */
async function hasSession(request: NextRequest): Promise<boolean> {
  if (!request.cookies.getAll().some((cookie) => cookie.name.endsWith("better-auth.session_token"))) return false;
  return Boolean(await getAuth().api.getSession({ headers: request.headers }));
}

export const config = {
  // Everything but the build's own files and the public ones (fonts, covers, the icons, the logo; the sign-in page needs them).
  // Plates are left out too: the image optimizer fetches them itself, with none of the visitor's cookies, so a gated plate would
  // never load. The plates route checks the world's rating itself.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon\\.png|logo\\.svg|fonts/|covers/|plates/).*)"],
};
