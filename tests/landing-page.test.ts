// What the signed-out front page promises: who the reader could be, where each way in goes, and that authors join by invitation.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing } from "@/components/Landing";
import type { Person } from "@/lib/titles";

// The masthead holds the client-side account menu; this test is about the page's own words and links.
vi.mock("@/components/Masthead", () => ({ Masthead: () => null }));

const person = (n: number, more: Partial<Person> = {}): Person => ({
  slug: `a-title-${n}`,
  title: `Title ${n}`,
  name: `Ada Finch ${n}`,
  opens: false,
  who: "a lamplighter",
  where: "in the harbour of The Lamps",
  now: "The lamp you lit an hour ago is out.",
  act: "Climb the tower",
  world: "The Harbour",
  genre: "mystery",
  cloth: { color: "#336699", motif: "scales" },
  picture: null,
  href: `/t/a-title-${n}/first`,
  ...more,
});
const choices = [
  { id: "go-up", label: "Wake the harbour master", told: "You wake the harbour master." },
  { id: "go-home", label: "Go home and say nothing", told: "You go home." },
];
const page = (props: Partial<Parameters<typeof Landing>[0]> = {}) => renderToStaticMarkup(createElement(Landing, { people: [person(1), person(2), person(3)], choices, signUpOpen: true, ...props }));
const words = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("\u00a0", " ").replace(/\s+/g, " ");

describe("the signed-out front page", () => {
  it("says who the reader is and in whose world, what is happening and how it works, and begins that chapter with no account asked for", () => {
    const html = page();
    expect(words(html)).toContain("Tonight, you are a lamplighter in the harbour of The Lamps.");
    expect(words(html)).toContain("The lamp you lit an hour ago is out.");
    expect(words(html)).toContain("Read a chapter. Choose what you do. The next chapter is written for you.");
    expect(html).toMatch(/<a class="button" href="\/t\/a-title-1\/first">Climb the tower<\/a>/);
    expect(words(html)).toContain("Chapter one needs no account.");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("lays the night's books in one row, each a button named by who it makes the reader, with the open one pressed", () => {
    const html = page();
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Be a lamplighter in the harbour of The Lamps: Title 2"');
  });

  it("opens the title itself where the story leaves its character unnamed", () => {
    const html = page({ people: [person(1, { name: null, opens: true, who: "Title 1", where: "in the world of The Harbour" })] });
    expect(words(html)).toContain("Tonight, you open Title 1 in the world of The Harbour.");
  });

  it("carries a first choice into the chapter it ends, and shows none when there are none", () => {
    expect(page()).toContain('href="/t/a-title-1/first?choice=go-up">Wake the harbour master</a>');
    expect(page({ choices: [] })).not.toContain("Chapter one ends.");
  });

  it("offers an account when no title is ready, and sign-in in place of sign-up while registration is closed", () => {
    expect(page({ people: [], choices: [] })).toMatch(/<a class="button" href="\/sign-up">Make an account<\/a>/);
    const closed = page({ people: [], choices: [], signUpOpen: false });
    expect(closed).toContain("Sign-up is closed for now. Sign in to begin.");
    expect(closed).not.toContain("/sign-up");
  });

  it("says authors join by invitation, points invited people at their link and others at sign-in, and offers no request form", () => {
    const html = page();
    expect(html).toContain("Authors join by invitation.");
    expect(html).toContain("Invited? Open the link you were sent.");
    expect(html).toContain("Bring your book, by invitation</a>");
    expect(html).toContain('href="/sign-in?next=%2Fworlds%2Fnew"');
    expect(html).not.toMatch(/<form|<input|request an invitation|apply|waitlist|sign up to (become|be) an author/i);
  });
});
