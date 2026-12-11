// What the signed-out front page promises: where its two calls to action go, and that authors join by invitation.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing } from "@/components/Landing";

// The masthead holds the client-side account menu; this test is about the page's own words and links.
vi.mock("@/components/Masthead", () => ({ Masthead: () => null }));

const html = renderToStaticMarkup(
  createElement(Landing, {
    covers: [{ title: { slug: "a-title-1234abcd", title: "A Title", hook: "A hook.", question: "A question?", genre: "mystery" }, href: "/t/a-title-1234abcd", kind: "Mystery · A World" }],
    worlds: [],
  }),
);

describe("the signed-out front page", () => {
  it("sends Start reading to sign-up, and a cover to its back cover, where it can be read before an account", () => {
    expect(html).toContain('href="/sign-up"');
    expect(html).toContain('href="/t/a-title-1234abcd"');
    expect(html).not.toContain("sign-up?next=%2Ft%2Fa-title-1234abcd");
  });

  it("says authors join by invitation, points invited people at their link and others at sign-in, and offers no request form", () => {
    expect(html).toContain("Authors join by invitation.");
    expect(html).toContain("Invited? Open the link you were sent.");
    expect(html).toContain('href="/sign-in?next=%2Fworlds%2Fnew"');
    expect(html).not.toMatch(/<form|<input|request an invitation|apply|waitlist/i);
  });

  it("never says that signing up makes someone an author", () => {
    expect(html).not.toMatch(/sign up to (become|be) an author/i);
  });
});
