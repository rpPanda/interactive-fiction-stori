// What the signed-out front page promises: where its two calls to action go, and that authors join by invitation.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing, type LandingCover } from "@/components/Landing";
import { CHOOSE, ENDINGS_CAPTION } from "@/lib/landing";

// The masthead holds the client-side account menu; this test is about the page's own words and links.
vi.mock("@/components/Masthead", () => ({ Masthead: () => null }));

const cover: LandingCover = { title: { slug: "a-title-1234abcd", title: "A Title", hook: "A hook.", question: "A question?", genre: "mystery" }, href: "/t/a-title-1234abcd", kind: "Mystery · A World", note: "3 chapters" };
const page = (props: Partial<Parameters<typeof Landing>[0]> = {}) =>
  renderToStaticMarkup(createElement(Landing, { covers: [cover], worlds: [], preview: null, signUpOpen: true, ...props }));

const html = page();

describe("the signed-out front page", () => {
  it("prints the three unselected choices and labels the sample continuation", () => {
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];

    expect(buttons).toHaveLength(3);
    expect(buttons.every((button) => !button.includes("disabled"))).toBe(true);
    for (const choice of CHOOSE.choices) expect(html).toContain(choice.option);
    expect(html).toContain(CHOOSE.page.text.replaceAll("&", "&amp;"));
    expect(html).not.toContain("the choice made in this example");
  });

  it("gives each choice its own continuation", () => {
    const continuations = CHOOSE.choices.map((choice) => choice.continuation);

    expect(new Set(continuations).size).toBe(3);
  });

  it("sends Start reading to sign-up, and a cover to its back cover, where it can be read before an account", () => {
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

  it("captions the endings as sample text", () => {
    expect(html).toContain(ENDINGS_CAPTION);
  });
});

describe("the signed-out front page's first action", () => {
  const preview = { slug: "a-title-1234abcd", title: "A Title" };

  it("reads chapter one of the title it is given, with the title beside the link and an account action", () => {
    const html = page({ preview });
    expect(html).toContain('href="/t/a-title-1234abcd/first"');
    expect(html).toContain(">Read chapter one of A Title</a>");
    expect(html).toContain("A sample of how a choice reads. The passage and the first continuation come from a story our engine wrote in a test; the other two are written by hand. Yours is written for you.");
    expect(html).toContain("Chapter one of <b>A Title</b> needs no account.");
    expect(html).toContain('href="/sign-up"');
  });

  it("offers sign-in in place of sign-up when registration is closed, and links to sign-up nowhere", () => {
    const html = page({ preview, signUpOpen: false });
    expect(html).toContain('href="/t/a-title-1234abcd/first"');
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

  it("keeps one ink button and one text link in the hero when a title can be read: chapter one and the account", () => {
    const html = page({ preview });
    expect(html.match(/class="textlink"/g)).toHaveLength(1);
    expect(html.match(/href="#authors"/g)).toHaveLength(1);
  });

  it("keeps the account button and the author link in the hero when nothing can be read", () => {
    const html = page({ preview: null });
    expect(html.match(/class="textlink"/g)).toHaveLength(1);
    expect(html.match(/href="#authors"/g)).toHaveLength(2);
  });
});
