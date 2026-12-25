// The back cover and the first-chapter page for a visitor with no account (app/t/[slug]/page.tsx and first/page.tsx). A visitor with
// no account is shown a title only as previewOf allows, and anything else (missing, private, taken off the shelf, not theirs, a chapter
// withheld) gets the same sign-in redirect. A signed-in owner of an ask still gets the back cover of their own title.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import pg from "pg";
import { ImageResponse } from "next/og";
import { hasLocalMatch } from "next/dist/shared/lib/match-local-pattern";
import { Landing } from "@/components/Landing";
import { TitleTags } from "@/components/TitleTags";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { askForTitle } from "@/src/story/ask";
import { landingData } from "@/src/story/front";
import { PROTAGONIST } from "@/src/story/pool";
import { titleSlug, tonightsTitles } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { DISCOVERY_STALE } from "@/src/publishing/messages";
import { discoveryConsent, markReady, setDiscovery, setRating } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor, snapshotAt } from "@/src/world/snapshot";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb, databaseNow } from "./test-db";
import { buildWorld } from "./world-fixture";
import BackCover, { generateMetadata as backMetadata } from "@/app/t/[slug]/page";
import FirstChapter, { generateMetadata as firstMetadata } from "@/app/t/[slug]/first/page";
import SignInPage from "@/app/sign-in/page";
import { GET as coverPng, GET as editionCard, HEAD as coverHead } from "@/app/t/[slug]/cover.png/route";
import { sendSample } from "@/app/t/[slug]/CopySampleLink";
import { createStory } from "@/src/story/store";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { robotsFor, sitemapFor, titleRobots } from "@/src/story/discovery";
import { drawable, pictureWithinLimits } from "@/src/story/share";
import type { StoryTags } from "@/src/story/tags";
import { OpenBook } from "@/app/t/[slug]/OpenBook";
import { FirstChoice } from "@/app/t/[slug]/first/FirstChoice";

const mocked = vi.hoisted(() => ({
  reader: null as unknown,
  user: null as unknown,
  jar: new Map<string, string>(),
  failing: new Set<string>(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("next/headers", async (original) => ({
  ...(await original<typeof import("next/headers")>()),
  cookies: async () => ({
    get: (name: string) => (mocked.jar.has(name) ? { name, value: mocked.jar.get(name) } : undefined),
    set: (name: string, value: string) => void mocked.jar.set(name, value),
  }),
}));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));
vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => mocked.user }));
vi.mock("@/components/Masthead", () => ({ Masthead: () => null }));
vi.mock("@/src/story/prepared", async (original) => {
  const real = await original<typeof import("@/src/story/prepared")>();
  return {
    ...real,
    previewOf: (...args: Parameters<typeof real.previewOf>) => {
      if (mocked.failing.has(args[1])) throw new Error("a preview check the test made fail");
      return real.previewOf(...args);
    },
  };
});

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const shelfPlan = (title: string, surname: string) => ({
  ...placeholdered,
  title,
  cast: placeholdered.cast.map((c, i) => (i === 2 ? { ...c, name: `Mr. ${surname}` } : c)),
  telling: { mode: "close", viewpoints: [{ name: PROTAGONIST, about: "A typewriter girl at a City shipping office." }], person: "third" },
});
const SENTENCE = `${PROTAGONIST} opened the ledger at nine, and the lamps went out on Brook Street.`;
const SIGN_IN = (slug: string) => `NEXT_REDIRECT /sign-in?next=${encodeURIComponent(`/t/${slug}`)}`;
const STORY_TAGS: StoryTags = {
  kind: ["Magic system"],
  moods: ["Cosy", "Lighthearted"],
  pace: ["Steady"],
  era: ["Victorian"],
  setting: [],
  themes: ["Justice"],
  bonds: [],
  tropes: [],
  plot: [],
  stakes: ["Reputation or honour"],
  protagonist: [],
  structure: [],
  ending: ["Happy"],
  notices: ["Violence (not graphic)"],
};

/** What a page answers: its element (the default export), and the text of the element it puts inside its Suspense. */
async function answer(page: (props: never) => unknown, slug: string) {
  return strings(await pageTree(page, slug));
}
async function pageTree(page: (props: never) => unknown, slug: string) {
  const element = (await page({ params: Promise.resolve({ slug }) } as never)) as { props: { children: { type: (p: unknown) => unknown; props: unknown } } };
  const child = element.props.children;
  return await child.type(child.props);
}
function strings(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(strings);
  if (node && typeof node === "object" && "props" in node) return strings((node as { props: { children?: unknown } }).props.children);
  return [];
}
/** The addresses a page's links go to, in the order they are written. */
async function linksOf(page: (props: never) => unknown, slug: string): Promise<string[]> {
  const element = (await page({ params: Promise.resolve({ slug }) } as never)) as { props: { children: { type: (p: unknown) => unknown; props: unknown } } };
  const child = element.props.children;
  return hrefs(await child.type(child.props));
}
function hrefs(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(hrefs);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const { href, children } = (node as { props: { href?: unknown; children?: unknown } }).props;
  return [...(typeof href === "string" ? [href] : []), ...hrefs(children)];
}
/** What the first-chapter page hands its choice, and that choice as it is first printed. */
async function firstChoiceOf(slug: string) {
  const find = (node: unknown): ComponentProps<typeof FirstChoice> | null => {
    if (Array.isArray(node)) return node.map(find).find((found) => found) ?? null;
    if (!node || typeof node !== "object" || !("props" in node)) return null;
    const element = node as { type: unknown; props: { children?: unknown } };
    return element.type === FirstChoice ? (element.props as ComponentProps<typeof FirstChoice>) : find(element.props.children);
  };
  const props = find(await pageTree(FirstChapter, slug));
  return props && { ...props, html: renderToStaticMarkup(createElement(FirstChoice, props)) };
}
async function signInDetails(next: string) {
  const suspense = SignInPage({ searchParams: Promise.resolve({ next }) } as never) as {
    props: { children: { type: (props: unknown) => Promise<unknown>; props: unknown } };
  };
  const stage = (await suspense.props.children.type(suspense.props.children.props)) as {
    props: { lede: unknown; children: unknown };
  };
  const authForm = Array.isArray(stage.props.children) ? stage.props.children[0] : stage.props.children;
  const formProps =
    authForm && typeof authForm === "object" && "props" in authForm
      ? (authForm as { props: { next?: string } }).props
      : undefined;
  return { copy: strings(stage.props.lede).join(" "), next: formProps?.next };
}

function componentOrder(node: unknown, targets: unknown[]): unknown[] {
  if (Array.isArray(node)) return node.flatMap((child) => componentOrder(child, targets));
  if (!node || typeof node !== "object" || !("type" in node) || !("props" in node)) return [];
  const element = node as { type: unknown; props: { children?: unknown } };
  return [...(targets.includes(element.type) ? [element.type] : []), ...componentOrder(element.props.children, targets)];
}

/**
 * The requests a spied fetch was asked to make that could reach the network. A fresh process loads the layout engine's WebAssembly
 * from one data: URL, which is decoded in place and sends nothing, so that URL alone is let through; every other request is listed.
 */
function networkCalls(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls.map(([input]) => String(input instanceof Request ? input.url : input)).filter((url) => !url.startsWith("data:application/octet-stream;base64,"));
}

describe("the back cover and first chapter for a visitor with no account", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const owner = `anon_${"1".repeat(32)}`;
  const stranger = `anon_${"3".repeat(32)}`;
  const ownerUser = { id: owner, email: "owner@example.com", name: "Owner", role: "reader", siteKeys: false };
  const saved = { SITE_SIGNIN_REQUIRED: process.env.SITE_SIGNIN_REQUIRED };
  let listedSlug: string;
  let leakySlug: string;
  let askSlug: string;
  let ownAskSlug: string;
  let shutSlug: string;
  let cardStoryId: string;

  async function listed(title: string, paragraphs?: string[], tags?: StoryTags) {
    const id = randomUUID();
    const plan = { ...shelfPlan(title, "Quill"), ...(tags ? { tags } : {}) };
    await db.insertInto("story_plan_pool").values({ id, world_id: w.worldId, plan: JSON.stringify(plan), world_seq: await pinFor(db, w.worldId) }).execute();
    await writeTemplate(db, id, SENTENCE);
    if (paragraphs) {
      const row = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", id).executeTakeFirstOrThrow();
      await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(paragraphs) }).where("story_id", "=", row.story_id).where("number", "=", 1).execute();
    }
    return titleSlug(title, id);
  }

  async function asked(readerId: string, title: string) {
    const key = randomUUID();
    expect(await askForTitle(db, w.worldId, key, Infinity, { readerId, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(shelfPlan(title, "Pell")), world_seq: await pinFor(db, w.worldId) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id, SENTENCE);
    return titleSlug(title, row.id);
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
    (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();

    listedSlug = await listed("The Lamp Room", undefined, STORY_TAGS);
    leakySlug = await listed("The Leaky Room", [SENTENCE, `She read it twice. ${placeholdered.threads[0].answer.details[0].text} The lamps were lit.`]);
    shutSlug = await listed("The Shut Room");
    await edit({ kind: "title.desk.set", planId: (await db.selectFrom("story_plan_pool").select("id").where("world_id", "=", w.worldId).where("plan", "@>", JSON.stringify({ title: "The Shut Room" })).executeTakeFirstOrThrow()).id, desk: { status: "unlisted" } });
    askSlug = await asked(stranger, "The Stranger's Ask");
    await ensureReaderWorld(db, owner, w.worldId);
    ownAskSlug = await asked(owner, "The Owner's Ask");
    cardStoryId = await createStory(db, w.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.updateTable("story").set({ reader_id: owner }).where("id", "=", cardStoryId).execute();
  });
  beforeEach(() => {
    mocked.jar.clear();
    process.env.SITE_SIGNIN_REQUIRED = "on";
  });
  afterAll(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    delete (globalThis as { storyDb?: Db }).storyDb;
    delete (globalThis as { viewerDb?: Db }).viewerDb;
    await drop();
  });

  const signedOut = () => {
    mocked.reader = { id: randomUUID(), kind: "anonymous", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false };
    mocked.user = null;
  };
  const signedIn = () => {
    mocked.reader = { id: owner, kind: "user", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false };
    mocked.user = ownerUser;
  };

  it("shows a listed title's back cover, and its first chapter, to a visitor with no account", async () => {
    signedOut();
    const backCover = (await answer(BackCover, listedSlug)).join(" ");
    expect(backCover).toContain("Read the first chapter");
    expect(backCover).toContain("Sign in to open the book");
    expect(backCover).toMatch(new RegExp(`${PLAN.acts.length}\\s+chapters`));
    expect(backCover).not.toContain("planned in full");
    const chapter = (await answer(FirstChapter, listedSlug)).join(" ");
    expect(chapter).toContain("opened the ledger");
    const signIn = `/sign-in?next=${encodeURIComponent(`/t/${listedSlug}?open=1`)}`;
    const choice = await firstChoiceOf(listedSlug);
    expect(choice?.choices).toHaveLength(2);
    expect(JSON.stringify(choice?.choices)).not.toContain(PROTAGONIST);
    expect(choice?.html.match(/<button/g)).toHaveLength(2);
    expect(choice?.html).toContain(`href="${signIn}"`);
    expect(choice?.html).toContain("Sign in to go on");
  });

  it("keeps what a choice would give away off the first chapter: its told line, or every choice when the words themselves do", async () => {
    signedOut();
    const outcome = placeholdered.actions[0].outcome.slice(0, 180);
    const titled = async (title: string, surname: string, first: { label?: string; told?: string }) => {
      const id = randomUUID();
      await db.insertInto("story_plan_pool").values({ id, world_id: w.worldId, plan: JSON.stringify(shelfPlan(title, surname)), world_seq: await pinFor(db, w.worldId) }).execute();
      await writeTemplate(db, id, SENTENCE, first);
      return { id, slug: titleSlug(title, id) };
    };
    const telling = await titled("The Telling Choice", "Quill", { label: outcome });
    const told = await titled("The Told Choice", "Vane", { told: outcome });
    try {
      expect(await firstChoiceOf(telling.slug)).toBeNull();
      expect((await answer(FirstChapter, telling.slug)).join(" ")).toContain("A new edition begins at the beginning, so the first choice is yours.");
      expect(await linksOf(FirstChapter, telling.slug)).toContain(`/sign-in?next=${encodeURIComponent(`/t/${telling.slug}?open=1`)}`);
      const [first] = (await firstChoiceOf(told.slug))!.choices;
      expect(first.told).toBe(first.label);
    } finally {
      await db.deleteFrom("story_plan_pool").where("id", "in", [telling.id, told.id]).execute();
    }
  });

  it("lists current-rating tags and notices before the Open the book control", async () => {
    const restricted: StoryTags = {
      ...STORY_TAGS,
      kind: ["Slow burn", "Magic system"],
      moods: ["Cosy", "Tense", "Dark"],
      protagonist: ["Teen"],
      tropes: ["Enemies to lovers", "Found family"],
    };
    const markup = renderToStaticMarkup(createElement(TitleTags, { tags: restricted, rating: "teens" }));
    expect(markup).toContain("Content notices");
    expect(markup).toContain("Violence (not graphic)");
    expect(markup).toContain("Tense");
    expect(markup).toContain("Found family");
    expect(markup).not.toContain("Dark");
    expect(markup).not.toContain("Slow burn");
    expect(markup).not.toContain("Enemies to lovers");

    signedIn();
    const order = componentOrder(await pageTree(BackCover, listedSlug), [TitleTags, OpenBook]);
    expect(order).toEqual([TitleTags, OpenBook]);
  });

  it("answers the same, a sign-in redirect, for a missing title, an ask, a title taken off the shelf and a chapter withheld", async () => {
    signedOut();
    for (const slug of ["no-such-title-00000000", askSlug, shutSlug, leakySlug]) {
      await expect(BackCover({ params: Promise.resolve({ slug }) } as never), slug).rejects.toThrow(SIGN_IN(slug));
      await expect(FirstChapter({ params: Promise.resolve({ slug }) } as never), slug).rejects.toThrow(SIGN_IN(slug));
    }
  });

  it("explains title-link sign-in without naming the title and keeps the intended destination", async () => {
    signedOut();
    const open = await signInDetails(`/t/${listedSlug}?open=1`);
    const withheld = await signInDetails(`/t/${shutSlug}?open=1`);
    const explanation = "After you sign in, you’ll return to this title if it’s open to you.";

    expect(open.copy).toContain(explanation);
    expect(withheld.copy).toBe(open.copy);
    expect(open.copy).not.toContain(listedSlug);
    expect(withheld.copy).not.toContain(shutSlug);
    expect(open.copy).not.toContain("The Lamp Room");
    expect(withheld.copy).not.toContain("The Shut Room");
    expect(open.next).toBe(`/t/${listedSlug}?open=1`);
    expect(withheld.next).toBe(`/t/${shutSlug}?open=1`);
    expect((await signInDetails("/books")).copy).not.toContain(explanation);
  });

  it("tells a visitor sent here from a verification link that signing in confirms the address", async () => {
    signedOut();
    const verify = await signInDetails("/email/verify?user=u1&token=t1");
    expect(verify.copy).toContain("Sign in to confirm your email address.");
    expect(verify.next).toBe("/email/verify?user=u1&token=t1");
    expect((await signInDetails("/books")).copy).not.toContain("Sign in to confirm your email address.");
  });

  it("sends a signed-out visitor who holds an ask from before the gate to sign in, not to a not-found page", async () => {
    mocked.reader = { id: stranger, kind: "anonymous", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false };
    mocked.user = null;
    await expect(BackCover({ params: Promise.resolve({ slug: askSlug }) } as never)).rejects.toThrow(SIGN_IN(askSlug));
  });

  it("keeps a signed-in reader's own ask on its back cover", async () => {
    signedIn();
    expect(await answer(BackCover, ownAskSlug)).toContain("Cast");
  });

  it("answers a signed-in visitor to a missing title with not found, as before", async () => {
    signedIn();
    await expect(answer(BackCover, "no-such-title-00000000")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("gives the front page the first of tonight's titles a visitor with no account may read, skipping one whose chapter may not be shown, as slug and title only", async () => {
    expect((await landingData(db, await databaseNow(db))).preview).toEqual({ slug: listedSlug, title: "The Lamp Room" });
  });

  it("gives the front page no first chapter when no title tonight can be read by a visitor with no account", async () => {
    const lamp = await db.selectFrom("story_plan_pool").select("id").where("world_id", "=", w.worldId).where("plan", "@>", JSON.stringify({ title: "The Lamp Room" })).executeTakeFirstOrThrow();
    const desk = async (value: { status: "unlisted" } | null) =>
      expect((await applyEdits(db, w.worldId, [{ kind: "title.desk.set", planId: lamp.id, desk: value }], w.actor)).rejected).toEqual([]);
    await desk({ status: "unlisted" });
    try {
      expect((await landingData(db, await databaseNow(db))).preview).toBeNull();
    } finally {
      await desk(null);
    }
  });

  it("tells the front page whether sign-up is open, and the first chapter and back cover offer sign-up only where it is", async () => {
    signedOut();
    try {
      vi.stubEnv("SIGNUP", "on");
      expect((await landingData(db, await databaseNow(db))).signUpOpen).toBe(true);
      expect((await firstChoiceOf(listedSlug))?.signUp).toBe(`/sign-up?next=${encodeURIComponent(`/t/${listedSlug}?open=1`)}`);
      expect((await answer(BackCover, listedSlug)).join(" ")).toContain("Sign up to open the book");

      vi.stubEnv("SIGNUP", "off");
      expect((await landingData(db, await databaseNow(db))).signUpOpen).toBe(false);
      const chapter = (await answer(FirstChapter, listedSlug)).join(" ");
      const closed = await firstChoiceOf(listedSlug);
      expect(closed?.signUp).toBeNull();
      expect(closed?.html).not.toContain("/sign-up");
      expect(closed?.html).toContain("Sign in to go on");
      expect(chapter).toContain("Back to the back cover");
      expect((await answer(BackCover, listedSlug)).join(" ")).not.toContain("Sign up to open the book");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("gives a shared title's pages their own address, title, world line and cover on the configured origin, the same for every viewer", async () => {
    const origin = "https://ifstori.example";
    const configured = process.env.BETTER_AUTH_URL;
    process.env.BETTER_AUTH_URL = origin;
    try {
      signedOut();
      const outside = await backMetadata({ params: Promise.resolve({ slug: listedSlug }) } as never);
      expect(outside).toMatchObject({
        title: "The Lamp Room",
        description: "A harbour town and its lamps.",
        alternates: { canonical: `${origin}/t/${listedSlug}` },
        openGraph: { title: "The Lamp Room", url: `${origin}/t/${listedSlug}`, images: [{ url: `${origin}/t/${listedSlug}/cover.png`, width: 1200, height: 630 }] },
        twitter: { card: "summary_large_image", images: [`${origin}/t/${listedSlug}/cover.png`] },
      });
      expect(await firstMetadata({ params: Promise.resolve({ slug: listedSlug }) } as never)).toMatchObject({
        alternates: { canonical: `${origin}/t/${listedSlug}/first` },
        openGraph: { url: `${origin}/t/${listedSlug}/first` },
      });
      signedIn();
      expect(await backMetadata({ params: Promise.resolve({ slug: listedSlug }) } as never)).toEqual(outside);
    } finally {
      if (configured === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = configured;
    }
  });

  it("gives a title that is not shared, and a site with no usable origin, the generic metadata only", async () => {
    const configured = process.env.BETTER_AUTH_URL;
    const generic = { back: { title: "The back cover" }, first: { title: "The first chapter" } };
    const backOf = (slug: string) => backMetadata({ params: Promise.resolve({ slug }) } as never);
    const firstOf = (slug: string) => firstMetadata({ params: Promise.resolve({ slug }) } as never);
    try {
      process.env.BETTER_AUTH_URL = "https://ifstori.example";
      signedOut();
      for (const slug of ["no-such-title-00000000", askSlug, shutSlug, leakySlug]) {
        expect(await backOf(slug), slug).toEqual(generic.back);
        expect(await firstOf(slug), slug).toEqual(generic.first);
      }
      signedIn();
      expect(await backOf(ownAskSlug)).toEqual(generic.back);
      await db.updateTable("world").set({ visibility: "unlisted" }).where("id", "=", w.worldId).execute();
      try {
        expect(await backOf(listedSlug)).toEqual(generic.back);
        expect(await firstOf(listedSlug)).toEqual(generic.first);
      } finally {
        await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
      }
      delete process.env.BETTER_AUTH_URL;
      expect(await backOf(listedSlug)).toEqual(generic.back);
      process.env.BETTER_AUTH_URL = "not a web address";
      expect(await firstOf(listedSlug)).toEqual(generic.first);
    } finally {
      if (configured === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = configured;
    }
  });

  it("offers a sample link only for a title a visitor with no account may sample, on the configured origin", async () => {
    const configured = process.env.BETTER_AUTH_URL;
    process.env.BETTER_AUTH_URL = "https://ifstori.example";
    try {
      signedOut();
      const { readSampleLink } = await import("@/app/t/[slug]/read/actions");
      expect(await readSampleLink(listedSlug)).toBe(`https://ifstori.example/t/${listedSlug}`);
      for (const slug of ["no-such-title-00000000", askSlug, shutSlug, leakySlug]) expect(await readSampleLink(slug), slug).toBeNull();
      delete process.env.BETTER_AUTH_URL;
      expect(await readSampleLink(listedSlug)).toBeNull();
    } finally {
      if (configured === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = configured;
    }
  });

  it("draws a shared title's cover at 1200 by 630, never cached, and answers every other address with the same 404", async () => {
    signedOut();
    const cover = (slug: string, handler = coverPng) => handler(new Request(`http://localhost/t/${slug}/cover.png`), { params: Promise.resolve({ slug }) } as never);
    const drawn = await cover(listedSlug);
    expect(drawn.status).toBe(200);
    expect(drawn.headers.get("content-type")).toBe("image/png");
    expect(drawn.headers.get("cache-control")).toBe("no-store");
    expect([...drawn.headers.keys()].sort()).toEqual(["cache-control", "content-type"]);
    expect(Buffer.from(await drawn.clone().arrayBuffer()).equals(readFileSync("brand/cover-fallback.png"))).toBe(false);
    const view = new DataView(await drawn.arrayBuffer());
    expect({ width: view.getUint32(16), height: view.getUint32(20) }).toEqual({ width: 1200, height: 630 });
    expect((await cover(listedSlug, coverHead)).status).toBe(200);

    const refusal = async (slug: string) => {
      const response = await cover(slug);
      return [response.status, [...response.headers.keys()].sort().join(","), response.headers.get("cache-control"), response.headers.get("content-type"), await response.text()];
    };
    const missing = await refusal("no-such-title-00000000");
    expect(missing).toEqual([404, "cache-control,content-type", "no-store", "text/plain; charset=utf-8", "Not found"]);
    for (const slug of [askSlug, shutSlug, leakySlug, ownAskSlug]) expect(await refusal(slug), slug).toEqual(missing);
    await db.updateTable("world").set({ visibility: "unlisted" }).where("id", "=", w.worldId).execute();
    try {
      expect(await refusal(listedSlug)).toEqual(missing);
    } finally {
      await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    }
  });

  it("sends the static cover for a shared sample whose drawing fails, logged once with its address, and keeps the 404 for every other address", async () => {
    signedOut();
    const cover = (slug: string) => coverPng(new Request(`http://localhost/t/${slug}/cover.png`), { params: Promise.resolve({ slug }) } as never);
    const broken = vi.spyOn(ImageResponse.prototype, "arrayBuffer").mockRejectedValue(new Error("the renderer is down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("the static cover must not fetch"));
    try {
      const fallback = await cover(listedSlug);
      expect(fallback.status).toBe(200);
      expect(fallback.headers.get("content-type")).toBe("image/png");
      expect(fallback.headers.get("cache-control")).toBe("no-store");
      const bytes = Buffer.from(await fallback.arrayBuffer());
      expect(bytes.equals(readFileSync("brand/cover-fallback.png"))).toBe(true);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect({ width: view.getUint32(16), height: view.getUint32(20) }).toEqual({ width: 1200, height: 630 });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(String(logged.mock.calls[0][0])).toContain(listedSlug);
      for (const slug of ["no-such-title-00000000", askSlug, shutSlug, leakySlug]) expect((await cover(slug)).status, slug).toBe(404);
      expect(networkCalls(fetched)).toEqual([]);
    } finally {
      broken.mockRestore();
      logged.mockRestore();
      fetched.mockRestore();
    }
  });

  it("serves an edition card only to its signed-in owner, with a private no-store PNG", async () => {
    const card = () =>
      editionCard(new Request(`http://localhost/t/${listedSlug}/cover.png?edition=${cardStoryId}&number=413&finished=2026-12-21`), { params: Promise.resolve({ slug: listedSlug }) } as never);
    signedOut();
    const refused = await card();
    expect(refused.status).toBe(404);
    expect(refused.headers.get("cache-control")).toBe("private, no-store");

    mocked.reader = { id: stranger, kind: "user", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false };
    mocked.user = { ...ownerUser, id: stranger };
    expect((await card()).status).toBe(404);

    signedIn();
    const drawn = await card();
    expect(drawn.status).toBe(200);
    expect(drawn.headers.get("content-type")).toBe("image/png");
    expect(drawn.headers.get("cache-control")).toBe("private, no-store");
    const bytes = new DataView(await drawn.arrayBuffer());
    expect({ width: bytes.getUint32(16), height: bytes.getUint32(20) }).toEqual({ width: 1200, height: 630 });
  });

  it("draws a title and world line with emoji and a non-Latin script with no fetch at all, as the same 1200 by 630 cover", async () => {
    signedOut();
    const cover = (slug: string) => coverPng(new Request(`http://localhost/t/${slug}/cover.png`), { params: Promise.resolve({ slug }) } as never);
    const messy = await listed("The Lamp 🕯️ Room — Лампа 灯台 🔥");
    await db.updateTable("world").set({ name: "Quell 🔥 灯台 مرحبا" }).where("id", "=", w.worldId).execute();
    try {
      const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("the cover must not fetch"));
      try {
        await cover(listedSlug);
        const drawn = await cover(messy);
        expect(drawn.status).toBe(200);
        expect(drawn.headers.get("content-type")).toBe("image/png");
        expect(drawn.headers.get("cache-control")).toBe("no-store");
        expect(Buffer.from(await drawn.clone().arrayBuffer()).equals(readFileSync("brand/cover-fallback.png"))).toBe(false);
        const view = new DataView(await drawn.arrayBuffer());
        expect({ width: view.getUint32(16), height: view.getUint32(20) }).toEqual({ width: 1200, height: 630 });
        expect(networkCalls(fetched)).toEqual([]);
      } finally {
        fetched.mockRestore();
      }
    } finally {
      await db.updateTable("world").set({ name: "Quell" }).where("id", "=", w.worldId).execute();
    }
  });

  it("draws every character the cut keeps with no fetch, and cuts the rest", async () => {
    const ranges: [number, number][] = [[0x20, 0x7e], [0xa0, 0xff], [0x2013, 0x2014], [0x2018, 0x2019], [0x201c, 0x201d]];
    const kept = ranges.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i))).filter((ch) => ch !== "\u00ad").join("");
    expect(drawable(`${kept}🕯Λ灯\u00ad`, 10_000)).toBe(kept.replace(/\s+/g, " ").trim());
    expect(drawable("🕯 Лампа", 10)).toBe("");
    const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("the renderer must not fetch"));
    try {
      await new ImageResponse(createElement("div", { style: { display: "flex" } }, "warm"), { width: 1200, height: 630 }).arrayBuffer();
      const drawnSet = await new ImageResponse(createElement("div", { style: { display: "flex", flexWrap: "wrap", width: 1100, fontSize: 28 } }, drawable(kept, 10_000)), { width: 1200, height: 630 }).arrayBuffer();
      expect(drawnSet.byteLength).toBeGreaterThan(0);
      expect(networkCalls(fetched)).toEqual([]);
    } finally {
      fetched.mockRestore();
    }
  });

  it("admits to the image optimizer only the local pictures the app sends it, never a cover", async () => {
    const { default: config } = await import("@/next.config");
    const patterns = config.images?.localPatterns;
    expect(hasLocalMatch(patterns, `/t/${listedSlug}/cover.png`)).toBe(false);
    expect(hasLocalMatch(patterns, `/t/${listedSlug}/cover.png?w=1`)).toBe(false);
    expect(hasLocalMatch(patterns, "/t/x/cover.png/")).toBe(false);
    expect(hasLocalMatch(patterns, `/plates/${w.worldId}/${randomUUID()}.webp?v=abc-1`)).toBe(true);
    expect(hasLocalMatch(patterns, "/plates/baker-street.webp")).toBe(false);
    expect(hasLocalMatch(patterns, "/story-art/v1/lamplighters-ledger.webp")).toBe(true);
    expect(hasLocalMatch(patterns, "/story-art/v1/lamplighters-ledger.webp?new=1")).toBe(false);
  });

  it("reads a cover picture's size from its header, and refuses one too big to draw", () => {
    const sample = new Uint8Array(30);
    const view = new DataView(sample.buffer);
    view.setUint32(0, 0x52494646);
    view.setUint32(8, 0x57454250);
    sample.set([0x56, 0x50, 0x38, 0x20], 12);
    view.setUint16(26, 1536, true);
    view.setUint16(28, 1024, true);
    expect(pictureWithinLimits(sample)).toBe(true);
    const wide = sample.slice();
    wide[26] = 0x00;
    wide[27] = 0x10;
    expect(pictureWithinLimits(wide)).toBe(false);
    expect(pictureWithinLimits(sample.slice(0, 20))).toBe(false);
  });

});

describe("the copy sample link", () => {
  const url = "https://ifstori.example/t/the-lamp-room-1a2b3c4d";
  const closed = () => Object.assign(new Error("Share canceled"), { name: "AbortError" });

  it("hands the link and its title to the share sheet, and copies nothing", async () => {
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    expect(await sendSample(url, "The Lamp Room", { share, writeText })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "The Lamp Room", url });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("gives the share sheet the words that go with the link, where it takes them", async () => {
    const share = vi.fn(async () => {});
    const words = "I finished The Lamp Room. What would you have done?";
    expect(await sendSample(url, "The Lamp Room", { share }, words)).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "The Lamp Room", url, text: words });
  });

  it("treats a share sheet the reader closes as a choice, not a failure", async () => {
    const writeText = vi.fn(async () => {});
    expect(await sendSample(url, "The Lamp Room", { share: async () => Promise.reject(closed()), writeText })).toBe("dismissed");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies when the share sheet fails otherwise, and offers the address to select when the clipboard refuses or is missing", async () => {
    expect(await sendSample(url, "The Lamp Room", { share: async () => Promise.reject(new Error("no")), writeText: async () => {} })).toBe("copied");
    expect(await sendSample(url, "The Lamp Room", { writeText: async () => Promise.reject(new Error("denied")) })).toBe("selectable");
    expect(await sendSample(url, "The Lamp Room", {})).toBe("selectable");
  });
});

describe("the front page's first title for a visitor with no account", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const LEAKY = [SENTENCE, `She read it twice. ${placeholdered.threads[0].answer.details[0].text} The lamps were lit.`];
  const tonight = async () => tonightsTitles(db, await databaseNow(db));

  async function setChapter(planId: string, paragraphs: string[]) {
    const row = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", planId).executeTakeFirstOrThrow();
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(paragraphs) }).where("story_id", "=", row.story_id).where("number", "=", 1).execute();
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    for (const title of ["The Unsafe Room", "The Readable Room", "The Last Room"]) {
      const id = randomUUID();
      await db.insertInto("story_plan_pool").values({ id, world_id: w.worldId, plan: JSON.stringify(shelfPlan(title, "Quill")), world_seq: await pinFor(db, w.worldId) }).execute();
      await writeTemplate(db, id, SENTENCE);
    }
    expect(await tonight()).toHaveLength(3);
  });
  afterAll(() => drop());
  afterEach(() => {
    mocked.failing.clear();
    vi.unstubAllEnvs();
  });

  it("skips a first title whose chapter may not be shown, and takes the first readable one after it", async () => {
    const [unsafe, readable] = await tonight();
    await setChapter(unsafe.planId, LEAKY);
    try {
      expect((await tonight())[0].planId).toBe(unsafe.planId);
      const data = await landingData(db, await databaseNow(db));
      expect(data.preview).toEqual({ slug: readable.slug, title: readable.title });
      expect(JSON.stringify({ worlds: data.worlds, preview: data.preview })).not.toContain(unsafe.slug);
      const html = renderToStaticMarkup(createElement(Landing, data));
      expect(html).toContain(`href="/t/${readable.slug}/first"`);
      expect(html).not.toContain(`/t/${unsafe.slug}/first`);
      expect(html).not.toContain(`Chapter one of <b>${unsafe.title}</b>`);
    } finally {
      await setChapter(unsafe.planId, [SENTENCE]);
    }
  });

  it("takes the next title when the check for the first one throws, and its warning names no title", async () => {
    const [thrown, readable] = await tonight();
    mocked.failing.add(thrown.slug);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect((await landingData(db, await databaseNow(db))).preview).toEqual({ slug: readable.slug, title: readable.title });
      expect(warn).toHaveBeenCalled();
      expect(warn.mock.calls.flat().join(" ")).not.toContain(thrown.slug);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps the front page's account action, and promises no chapter, when no title can be checked", async () => {
    vi.stubEnv("SIGNUP", "on");
    for (const t of await tonight()) mocked.failing.add(t.slug);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const data = await landingData(db, await databaseNow(db));
      expect(data.preview).toBeNull();
      const html = renderToStaticMarkup(createElement(Landing, data));
      expect(html).toContain('href="/sign-up"');
      expect(html).not.toContain("Read chapter one");
      expect(html).not.toContain("disabled");
    } finally {
      warn.mockRestore();
    }
  });

  // The live database counts every byte a page asks for: a front page that fetched whole worlds and the shelf several times over used up a month's allowance (December 2026).
  it("reads the shelf once, and never a whole world or a chapter it does not check", async () => {
    vi.stubEnv("PUBLIC_DISCOVERY", "on");
    const published = await applyEdits(db, w.worldId, [{ kind: "version.publish", label: "first" }], w.actor);
    await db.updateTable("story_plan_pool").set({ world_seq: published.applied[0].seq }).where("world_id", "=", w.worldId).execute();
    await setDiscovery(db, w.worldId, true, w.actor);
    // Publishing keeps the version's snapshot, as the author's action does.
    await snapshotAt(db, w.worldId, published.applied[0].seq);
    const asked: string[] = [];
    const real = pg.Client.prototype.query;
    const query = vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (this: pg.Client, ...args: unknown[]) {
      asked.push(typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text);
      return (real as (...a: unknown[]) => unknown).apply(this, args) as never;
    });
    try {
      const data = await landingData(db, await databaseNow(db));
      expect(data.picks.length + data.covers.length).toBe(3);
      expect(data.worlds[0].about).toBe("A harbour town and its lamps.");
    } finally {
      query.mockRestore();
    }
    expect(asked.filter((q) => /"plan".* from "story_plan_pool" where "world_id" in/.test(q))).toHaveLength(1);
    expect(asked.filter((q) => /"state" from "world_snapshot"/.test(q))).toEqual([]);
    expect(asked.filter((q) => /"paragraphs".* from "story_chapter" where "story_id" in/.test(q))).toEqual([]);
  });
});

describe("the sample stories search engines may list, and the front page's start group", () => {
  const origin = "https://ifstori.example";
  let db: Db;
  let drop: () => Promise<void>;
  let author: Awaited<ReturnType<typeof readyWorld>>;
  let other: Awaited<ReturnType<typeof readyWorld>>;
  let harbour: string[];
  let leaky: string;
  let quay: string;
  const LEAKY = [SENTENCE, `She read it twice. ${placeholdered.threads[0].answer.details[0].text} The lamps were lit.`];

  async function readyWorld() {
    const w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    return w;
  }

  async function titleIn(worldId: string, name: string, paragraphs?: string[]) {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify(shelfPlan(name, "Quill")), world_seq: await pinFor(db, worldId) }).execute();
    await writeTemplate(db, id, SENTENCE);
    if (paragraphs) {
      const row = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", id).executeTakeFirstOrThrow();
      await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(paragraphs) }).where("story_id", "=", row.story_id).where("number", "=", 1).execute();
    }
    return titleSlug(name, id);
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db }).storyDb = db;
    author = await readyWorld();
    other = await readyWorld();
    // Made first, so it comes first on the shelf: its chapter may not be shown to a visitor with no account, so it is never listed.
    leaky = await titleIn(author.worldId, "The Leaky Harbour Room", LEAKY);
    harbour = [];
    for (const name of ["The Harbour Room", "The Second Harbour Room", "The Third Harbour Room", "The Fourth Harbour Room"]) harbour.push(await titleIn(author.worldId, name));
    quay = await titleIn(other.worldId, "The Quay Room");
  });
  beforeEach(async () => {
    await setDiscovery(db, author.worldId, false, author.actor);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });

  it("tells search engines nothing, and starts the front page with nothing, while discovery is off, as by default", async () => {
    await setDiscovery(db, author.worldId, true, author.actor);
    vi.stubEnv("BETTER_AUTH_URL", origin);
    expect(await robotsFor(db)).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    expect(await sitemapFor(db)).toEqual([]);
    expect(await robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    expect(await sitemap()).toEqual([]);
    expect(await titleRobots(db, harbour[0])).toBeNull();
    const data = await landingData(db, await databaseNow(db));
    expect(data.picks).toEqual([]);
    expect(renderToStaticMarkup(createElement(Landing, data))).not.toContain("Start with these stories");
  });

  it("lists the front page and the first three samples of the one world whose author chose it, and none of the other world's", async () => {
    await setDiscovery(db, author.worldId, true, author.actor);
    vi.stubEnv("PUBLIC_DISCOVERY", "on");
    vi.stubEnv("BETTER_AUTH_URL", origin);
    const listed = harbour.slice(0, 3);
    expect(await sitemapFor(db)).toEqual([{ url: `${origin}/` }, ...listed.map((slug) => ({ url: `${origin}/t/${slug}` }))]);
    expect(await sitemap()).toEqual(await sitemapFor(db));
    expect(await robotsFor(db)).toEqual({ rules: { userAgent: "*", allow: ["/$", ...listed.map((slug) => `/t/${slug}$`)], disallow: "/" }, sitemap: `${origin}/sitemap.xml` });
    expect(await titleRobots(db, harbour[0])).toEqual({ index: true, follow: true });
    expect(await titleRobots(db, harbour[3])).toEqual({ index: false, follow: true });
    expect(await titleRobots(db, leaky)).toEqual({ index: false, follow: true });
    expect(await titleRobots(db, quay)).toEqual({ index: false, follow: true });
  });

  it("drops a sample at once when its author takes the choice back, or when the choice stops holding, and never brings it back by itself", async () => {
    vi.stubEnv("PUBLIC_DISCOVERY", "on");
    vi.stubEnv("BETTER_AUTH_URL", origin);
    const home = [{ url: `${origin}/` }];
    await setDiscovery(db, author.worldId, true, author.actor);
    expect(await sitemapFor(db)).toHaveLength(4);
    await setDiscovery(db, author.worldId, false, author.actor);
    expect(await sitemapFor(db)).toEqual(home);
    await setDiscovery(db, author.worldId, true, author.actor);
    // Who may read the world is changed and changed back: that ends the choice, and making it public again does not restore it.
    await db.updateTable("world").set({ visibility: "unlisted" }).where("id", "=", author.worldId).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", author.worldId).execute();
    expect(await sitemapFor(db)).toEqual(home);
    await setDiscovery(db, author.worldId, true, author.actor);
    expect(await sitemapFor(db)).toHaveLength(4);
    await setRating(db, author.worldId, "adults", author.actor);
    expect(await sitemapFor(db)).toEqual(home);
    expect(await robotsFor(db)).toEqual({ rules: { userAgent: "*", allow: ["/$"], disallow: "/" }, sitemap: `${origin}/sitemap.xml` });
  });

  it("refuses to list from a page the world has moved past, so a stale tick never renews a choice unseen", async () => {
    const generation = async () => Number((await db.selectFrom("world").select("guest_edition_generation").where("id", "=", author.worldId).executeTakeFirstOrThrow()).guest_edition_generation);
    const shown = await generation();
    await db.updateTable("world").set({ visibility: "unlisted" }).where("id", "=", author.worldId).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", author.worldId).execute();
    expect(await generation()).toBeGreaterThan(shown);
    await expect(setDiscovery(db, author.worldId, true, author.actor, shown)).rejects.toThrow(DISCOVERY_STALE);
    expect((await discoveryConsent(db, author.worldId)).listed).toBe(false);
    await setDiscovery(db, author.worldId, true, author.actor, await generation());
    expect((await discoveryConsent(db, author.worldId)).current).toBe(true);
  });

  it("starts the front page with the first three samples that may be listed, taken off its shelf so that none shows twice, and only while discovery is on", async () => {
    await setDiscovery(db, author.worldId, true, author.actor);
    const now = await databaseNow(db);
    expect((await landingData(db, now)).picks).toEqual([]);
    vi.stubEnv("PUBLIC_DISCOVERY", "on");
    vi.stubEnv("BETTER_AUTH_URL", origin);
    const data = await landingData(db, now);
    const hrefs = harbour.slice(0, 3).map((slug) => `/t/${slug}`);
    expect(data.picks.map((c) => c.href)).toEqual(hrefs);
    for (const href of hrefs) expect(data.covers.map((c) => c.href)).not.toContain(href);
    const html = renderToStaticMarkup(createElement(Landing, data));
    expect(html).toContain("Start with these stories");
    for (const href of hrefs) expect(html.split(`href="${href}"`).length - 1, href).toBe(1);
  });
});
