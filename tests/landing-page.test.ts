// What the signed-out front page promises: where its two calls to action go, and that authors join by invitation.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing, type LandingCover } from "@/components/Landing";

// The masthead holds the client-side account menu; this test is about the page's own words and links.
vi.mock("@/components/Masthead", () => ({ Masthead: () => null }));

const cover: LandingCover = { title: { slug: "a-title-1234abcd", title: "A Title", hook: "A hook.", question: "A question?", genre: "mystery" }, href: "/t/a-title-1234abcd", kind: "Mystery · A World", note: "3 chapters" };
const page = (props: Partial<Parameters<typeof Landing>[0]> = {}) =>
  renderToStaticMarkup(createElement(Landing, { covers: [cover], preview: null, signUpOpen: true, ...props }));

const html = page();

describe("the signed-out front page", () => {
  it("sends the account link to sign-up, and a cover to its back cover, where it can be read before an account", () => {
    expect(html).toContain('href="/sign-up"');
    expect(html).toContain('href="/t/a-title-1234abcd"');
    expect(html).not.toContain("sign-up?next=%2Ft%2Fa-title-1234abcd");
  });

  it("says authors join by invitation, points invited people at their link and others at sign-in, and offers no request form", () => {
    expect(html).toContain("Authors join by invitation.");
    expect(html).toContain("Invited? Open the link you were sent.");
    expect(html).toContain("Bring your book, by invitation</a>");
    expect(html).toContain('href="/sign-in?next=%2Fworlds%2Fnew"');
    expect(html).not.toMatch(/<form|<input|request an invitation|apply|waitlist/i);
  });

  it("never says that signing up makes someone an author", () => {
    expect(html).not.toMatch(/sign up to (become|be) an author/i);
  });

  it("shows three covers, each named by what it prints and captioned with its own length", () => {
    const four = [1, 2, 3, 4].map((n) => ({ ...cover, title: { ...cover.title, slug: `a-title-${n}`, title: `Title ${n}` }, href: `/t/a-title-${n}`, note: `Length ${n}` }));
    const shown = page({ covers: four });
    expect(shown.match(/<figure/g)).toHaveLength(3);
    expect(shown).toContain("<small>Length 3</small>");
    expect(shown).toMatch(/<p(?![^>]*role=)[^>]*>A question\?<\/p>/);
    expect(shown).not.toContain("Length 4");
    expect(shown).not.toContain("From about 20 minutes");
    expect(shown).not.toMatch(/<a[^>]*aria-label/);
  });

  it("opens on the lead title's cover in its own band and picture, and on its question when it has no picture", () => {
    const drawn = page({ lead: { ...cover.title, cover: { src: "/plates/w/p.webp", alt: "A foggy street." } } });
    expect(drawn).toContain('data-lead="mystery"');
    expect(drawn).toMatch(/<img[^>]*alt="A foggy street\."/);
    const typed = page({ lead: cover.title, covers: [] });
    expect(typed).toContain(">A question?</p>");
    expect(page({ covers: [] })).not.toContain("data-lead");
  });
});

describe("the signed-out front page's first action", () => {
  const preview = { slug: "a-title-1234abcd", title: "A Title" };
  const lead = { ...cover.title, world: "A World" };
  const choices = ["Open the letter", "Follow the clerk", "Go home"].map((label, i) => ({ id: `c${i}`, label, told: `${label}, told.` }));

  it("offers the story's own first choices to press, under what ifstori is and the story's hook", () => {
    const html = page({ lead, preview, choices });
    expect(html).toContain("<span>Choose what happens next.</span>");
    expect(html).toContain("A hook.");
    expect((html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).map((b) => b.replace(/<[^>]+>/g, ""))).toEqual(choices.map((c) => c.label));
    expect(html).toContain("<b>A Title</b>, a story in the world of A World. Chapter one needs no account.");
    // Only what is pressed is told, and the choices are the whole of the first screen's asking.
    expect(html).not.toContain("told.");
    expect(html).not.toContain(">Read chapter one");
  });

  it("reads chapter one of the title when it ends on no choices", () => {
    const html = page({ lead, preview });
    expect(html).toContain('href="/t/a-title-1234abcd/first"');
    expect(html).toContain(">Read chapter one of A Title</a>");
    expect(html).not.toContain("<button");
  });

  it("offers sign-in in place of sign-up when registration is closed, and links to sign-up nowhere", () => {
    const html = page({ lead, preview, choices, signUpOpen: false });
    expect(html).toContain('href="/sign-in"');
    expect(html).not.toContain("/sign-up");
    expect(html).not.toContain("Make an account");
  });

  it("keeps an account action and makes no promise to read when there is nothing to read, with no disabled control", () => {
    const html = page({ covers: [], preview: null });
    expect(html).toContain('href="/sign-up"');
    expect(html).not.toContain("Read chapter one");
    expect(html).not.toContain("disabled");
  });

  it("says sign-in is the way on, and links to sign-up nowhere, when nothing is shown and registration is closed", () => {
    const html = page({ covers: [], preview: null, signUpOpen: false });
    expect(html).toContain("Sign-up is closed for now. Sign in to begin.");
    expect(html).not.toContain("/sign-up");
  });
});
