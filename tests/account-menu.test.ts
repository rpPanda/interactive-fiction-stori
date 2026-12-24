// The masthead's account menu when the session check fails: never "Sign in" for a check that failed, and the known reader stays.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountMenu } from "@/components/AccountMenu";

const session = vi.hoisted(() => ({ state: {} as object }));

vi.mock("@/src/auth/client", () => ({ authClient: { useSession: () => session.state } }));
vi.mock("@/lib/library-sync", () => ({ signOutClearing: async () => {}, SIGN_OUT_UNSAVED: "", UnsavedBooksError: Error }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));

const render = (state: object) => {
  session.state = state;
  return renderToStaticMarkup(createElement(AccountMenu));
};

describe("the account menu while the session check fails", () => {
  it("shows no sign-in link when the check fails before any session is known", () => {
    expect(render({ data: null, error: { status: 429 }, isPending: false })).not.toContain("Sign in");
  });

  it("keeps the signed-in reader's name when a later check fails", () => {
    expect(render({ data: { user: { name: "Ada", role: "reader" } }, error: { status: 429 }, isPending: false })).toContain("Ada");
  });
});
