// Invitations to become an author, and the superadmin's page that makes and ends them: a link works once, only for its
// address, not after seven days or a withdrawal; promoting and demoting change what an account may open, at once.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { show } from "./show-page";
import { createTestDb } from "./test-db";

const mocked = vi.hoisted(() => ({ reader: null as unknown, session: null as { id: string; email: string; name: string; role: string; siteKeys: boolean } | null, refreshed: 0 }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => void mocked.refreshed++ }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => mocked.reader }));
vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => mocked.session }));

const saved = { DATABASE_URL: process.env.DATABASE_URL, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL, WORLD_EDITING: process.env.WORLD_EDITING };
const DAY = 24 * 60 * 60 * 1000;

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: typeof testDb.db;

const people = { boss: "u-boss", writer: "u-writer", reader: "u-reader", invitee: "u-invitee", stranger: "u-stranger", plain: "u-plain" };
const emailOf = (key: keyof typeof people) => `${key}@example.com`;
const world = randomUUID();

const roleOf = async (key: keyof typeof people) => (await db.selectFrom("auth_user").select(["role", "site_keys"]).where("id", "=", people[key]).executeTakeFirstOrThrow());
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

/** The reader the site would build for this account: what the database says it may do, read the way readerFlags reads it. */
async function as(key: keyof typeof people | null) {
  const { readerFlags } = await import("@/src/identity/reader");
  mocked.reader = key ? { id: people[key], kind: "user", ...(await readerFlags(db, people[key])) } : null;
  const row = key ? await db.selectFrom("auth_user").select(["email", "name", "role", "site_keys"]).where("id", "=", people[key]).executeTakeFirstOrThrow() : null;
  mocked.session = row ? { id: people[key!], email: row.email, name: row.name, role: row.role, siteKeys: row.site_keys } : null;
}

/** Makes an invitation through the superadmin's action and returns its token, as the link carries it. */
async function inviteFor(address: string): Promise<string> {
  const { invite } = await import("@/app/admin/actions");
  await as("boss");
  const made = await invite(null, form({ email: address }));
  if (!made || !("link" in made)) throw new Error(`no link: ${JSON.stringify(made)}`);
  return made.link.split("/invite/")[1];
}

const invitations = () => db.selectFrom("author_invite").selectAll().orderBy("created_at").execute();

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  process.env.DATABASE_URL = testDb.url;
  process.env.BETTER_AUTH_URL = "https://site.example";
  process.env.WORLD_EDITING = "on";
  const role = { boss: "superadmin", writer: "author", reader: "reader", invitee: "reader", stranger: "reader", plain: "reader" } as const;
  for (const [key, id] of Object.entries(people) as [keyof typeof people, string][]) {
    await db.insertInto("auth_user").values({ id, name: key, email: emailOf(key), role: role[key], site_keys: key === "writer" }).execute();
  }
  await db.insertInto("world").values({ id: world, name: "The writer's world", owner_id: people.writer }).execute();
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(async () => {
  mocked.refreshed = 0;
  await as(null);
});

describe("making an invitation", () => {
  it("gives a link with a token that is stored only as a hash, good for seven days", async () => {
    const token = await inviteFor(" Invitee@Example.com ");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = await invitations();
    expect(row).toMatchObject({ email: emailOf("invitee"), created_by: people.boss, used_at: null, revoked_at: null });
    expect(JSON.stringify(row)).not.toContain(token);
    const { hashToken, inviteStatus } = await import("@/src/auth/invites");
    expect(row.token_hash).toBe(await hashToken(token));
    const lifetime = row.expires_at.getTime() - row.created_at.getTime();
    expect(Math.abs(lifetime - 7 * DAY)).toBeLessThan(60_000);
    expect(inviteStatus(row)).toBe("pending");
    await db.deleteFrom("author_invite").execute();
  });

  it("is refused to anyone but the superadmin, and writes nothing", async () => {
    const actions = await import("@/app/admin/actions");
    const token = await inviteFor("someone@example.com");
    const [made] = await invitations();
    for (const who of ["writer", "reader", null] as const) {
      await as(who);
      expect(await actions.invite(null, form({ email: "another@example.com" }))).toEqual({ error: expect.any(String) });
      await actions.revoke(form({ id: made.id }));
      expect(await actions.promote(null, form({ email: emailOf("reader") }))).toEqual({ error: "Not allowed." });
      await actions.demote(form({ id: people.writer }));
      await actions.setSiteKeys(form({ id: people.writer, on: "no" }));
    }
    expect((await invitations()).map((i) => [i.email, i.revoked_at])).toEqual([["someone@example.com", null]]);
    expect(await roleOf("reader")).toEqual({ role: "reader", site_keys: false });
    expect(await roleOf("writer")).toEqual({ role: "author", site_keys: true });
    expect(token).toBeTruthy();
    await db.deleteFrom("author_invite").execute();
  });

  it("refuses an address that already writes, and a second invitation replaces the first", async () => {
    const { invite } = await import("@/app/admin/actions");
    await as("boss");
    expect(await invite(null, form({ email: emailOf("writer") }))).toEqual({ error: `${emailOf("writer")} already is an author.` });
    expect(await invite(null, form({ email: emailOf("boss") }))).toEqual({ error: `${emailOf("boss")} already is the superadmin.` });
    expect(await invite(null, form({ email: "not an address" }))).toEqual({ error: expect.stringContaining("email address") });

    const first = await inviteFor(emailOf("invitee"));
    const second = await inviteFor(emailOf("invitee"));
    const { acceptInvite } = await import("@/src/auth/invites");
    const user = { id: people.invitee, email: emailOf("invitee") };
    expect(await acceptInvite(db, first, user)).toEqual({ ok: false, reason: "invalid", status: "revoked" });
    expect(await acceptInvite(db, second, user)).toEqual({ ok: true });
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
  });
});

describe("one address at a time", () => {
  it("leaves one live invitation when two are made together", async () => {
    const { createInvite, listInvites } = await import("@/src/auth/invites");
    await db.deleteFrom("author_invite").execute();
    const made = await Promise.all([1, 2, 3].map(() => createInvite(db, { email: emailOf("plain"), createdBy: people.boss })));
    expect(made.every((m) => m.ok)).toBe(true);
    expect((await listInvites(db)).filter((i) => i.status === "pending")).toHaveLength(1);
    await db.deleteFrom("author_invite").execute();
  });

  it("is withdrawn by a change of that account's role, so a demoted author cannot redeem an old link", async () => {
    const { acceptInvite } = await import("@/src/auth/invites");
    const { grant } = await import("@/src/auth/grant");
    const token = await inviteFor(emailOf("plain"));
    await grant(db, emailOf("plain"), "author");
    await grant(db, emailOf("plain"), "revoke-author");
    expect(await acceptInvite(db, token, { id: people.plain, email: emailOf("plain") })).toEqual({ ok: false, reason: "invalid", status: "revoked" });
    expect((await roleOf("plain")).role).toBe("reader");
    await db.deleteFrom("author_invite").execute();
  });
});

describe("taking an invitation", () => {
  it("works once: the reader it was for becomes an author, and the same link does nothing after", async () => {
    const { acceptInvite } = await import("@/src/auth/invites");
    const token = await inviteFor(emailOf("invitee"));
    const user = { id: people.invitee, email: "Invitee@Example.com" };
    expect(await acceptInvite(db, token, user)).toEqual({ ok: true });
    expect(await roleOf("invitee")).toEqual({ role: "author", site_keys: false });
    expect(await db.selectFrom("author_invite").select(["used_by"]).executeTakeFirstOrThrow()).toEqual({ used_by: people.invitee });

    expect(await acceptInvite(db, token, user)).toEqual({ ok: false, reason: "invalid", status: "used" });
    // Not for anyone else either, once used.
    expect(await acceptInvite(db, token, { id: people.stranger, email: emailOf("stranger") })).toEqual({ ok: false, reason: "invalid", status: "used" });
    expect((await roleOf("stranger")).role).toBe("reader");
  });

  it("is for its address only: another account is refused and the invitation stays open", async () => {
    const { acceptInvite, inviteForToken } = await import("@/src/auth/invites");
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));
    expect(await acceptInvite(db, token, { id: people.stranger, email: emailOf("stranger") })).toEqual({ ok: false, reason: "wrong_email" });
    expect((await roleOf("stranger")).role).toBe("reader");
    expect((await inviteForToken(db, token))?.status).toBe("pending");
    expect(await acceptInvite(db, token, { id: people.invitee, email: emailOf("invitee") })).toEqual({ ok: true });
  });

  it("does not work after seven days", async () => {
    const { acceptInvite, inviteForToken, listInvites } = await import("@/src/auth/invites");
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));
    await db.updateTable("author_invite").set({ created_at: new Date(Date.now() - 7 * DAY - 1000), expires_at: new Date(Date.now() - 1000) }).where("used_at", "is", null).execute();
    expect(await acceptInvite(db, token, { id: people.invitee, email: emailOf("invitee") })).toEqual({ ok: false, reason: "invalid", status: "expired" });
    expect((await roleOf("invitee")).role).toBe("reader");
    expect((await inviteForToken(db, token))?.status).toBe("expired");
    expect((await listInvites(db)).find((i) => i.email === emailOf("invitee") && !i.used_at)?.status).toBe("expired");
  });

  it("does not work once it is withdrawn, and a used one cannot be withdrawn", async () => {
    const { acceptInvite, listInvites } = await import("@/src/auth/invites");
    const { revoke } = await import("@/app/admin/actions");
    await db.deleteFrom("author_invite").execute();
    const token = await inviteFor(emailOf("invitee"));
    const [made] = await invitations();
    await as("boss");
    await revoke(form({ id: made.id }));
    expect(await acceptInvite(db, token, { id: people.invitee, email: emailOf("invitee") })).toEqual({ ok: false, reason: "invalid", status: "revoked" });
    expect((await roleOf("invitee")).role).toBe("reader");

    const second = await inviteFor(emailOf("invitee"));
    expect(await acceptInvite(db, second, { id: people.invitee, email: emailOf("invitee") })).toEqual({ ok: true });
    await as("boss");
    const used = (await listInvites(db)).find((i) => i.status === "used")!;
    await revoke(form({ id: used.id }));
    expect((await listInvites(db)).find((i) => i.id === used.id)?.status).toBe("used");
  });

  it("is taken by exactly one of two requests that arrive together", async () => {
    const { acceptInvite } = await import("@/src/auth/invites");
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));
    const user = { id: people.invitee, email: emailOf("invitee") };
    const results = await Promise.all([acceptInvite(db, token, user), acceptInvite(db, token, user)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("does not turn the superadmin or an author into anything else", async () => {
    const { acceptInvite, hashToken } = await import("@/src/auth/invites");
    // Written by hand: the action refuses to make these, but an invitation from before the account was promoted can exist.
    for (const [key, role] of [["boss", "superadmin"], ["writer", "author"]] as const) {
      const token = key.padEnd(43, "x");
      await db.insertInto("author_invite").values({ email: emailOf(key), token_hash: await hashToken(token), expires_at: new Date(Date.now() + DAY) }).execute();
      expect(await acceptInvite(db, token, { id: people[key], email: emailOf(key) })).toEqual({ ok: true });
      expect((await roleOf(key)).role).toBe(role);
    }
  });

  it("answers a malformed or unknown token as not valid, without looking anything up", async () => {
    const { acceptInvite, inviteForToken } = await import("@/src/auth/invites");
    for (const bad of ["", "short", "x".repeat(43) + "!", "../".repeat(20), "A".repeat(43)]) {
      expect(await inviteForToken(db, bad)).toBeNull();
      expect(await acceptInvite(db, bad, { id: people.invitee, email: emailOf("invitee") })).toMatchObject({ ok: false, reason: "invalid" });
    }
  });
});

describe("the invitation page and its accept button", () => {
  const page = () => import("@/app/invite/[token]/page");
  const props = (token: string) => ({ params: Promise.resolve({ token }) });

  it("tells a signed-out visitor whom it is for and offers to make an account or sign in, coming back here", async () => {
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));
    await as(null);
    const text = await show(page, props(token));
    expect(text).toContain(emailOf("invitee"));
    expect(text).toContain(`/sign-up?next=${encodeURIComponent(`/invite/${token}`)}`);
    expect(text).toContain(`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`);
    expect(text).not.toContain("Accept and become an author");
  });

  it("offers the accept button to the account it is for, and says it is for another to anyone else", async () => {
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));
    await as("invitee");
    expect(await show(page, props(token))).toContain("Accept and become an author");
    await as("stranger");
    const other = await show(page, props(token));
    expect(other).toContain("This invitation is for another address.");
    expect(other).not.toContain("Accept and become an author");
  });

  it("says why a link is no good: unknown, used or withdrawn", async () => {
    await as("invitee");
    expect(await show(page, props("A".repeat(43)))).toContain("This invitation isn’t valid.");
    const token = await inviteFor(emailOf("plain"));
    await db.updateTable("author_invite").set({ used_at: new Date(), used_by: people.plain }).where("email", "=", emailOf("plain")).execute();
    expect(await show(page, props(token))).toContain("This invitation has been used.");
    await db.deleteFrom("author_invite").where("email", "=", emailOf("plain")).execute();
    const withdrawn = await inviteFor(emailOf("plain"));
    await db.updateTable("author_invite").set({ revoked_at: new Date() }).where("email", "=", emailOf("plain")).execute();
    expect(await show(page, props(withdrawn))).toContain("This invitation was withdrawn.");
  });

  it("makes an author of the account that presses it, and sends it to its worlds", async () => {
    const { accept } = await import("@/app/invite/[token]/actions");
    await db.deleteFrom("author_invite").execute();
    await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", people.invitee).execute();
    const token = await inviteFor(emailOf("invitee"));

    await as("stranger");
    await expect(accept(token)).rejects.toThrow(`NEXT_REDIRECT /invite/${token}`);
    expect((await roleOf("stranger")).role).toBe("reader");

    await as(null);
    await expect(accept(token)).rejects.toThrow(`NEXT_REDIRECT /sign-in?next=${encodeURIComponent(`/invite/${token}`)}`);

    await as("invitee");
    await expect(accept(token)).rejects.toThrow("NEXT_REDIRECT /worlds");
    expect((await roleOf("invitee")).role).toBe("author");
  });
});

describe("the admin page", () => {
  it("sends nothing of itself to anyone but the superadmin, not even its masthead", async () => {
    const layout = () => import("@/app/admin/layout");
    for (const who of ["writer", "reader", null] as const) {
      await as(who);
      await expect(show(layout, { children: "ADMIN CHROME" })).rejects.toThrow("NEXT_NOT_FOUND");
    }
    await as("boss");
    await expect(show(layout, { children: "ADMIN CHROME" })).resolves.toContain("ADMIN CHROME");
  });

  it("shows the model spend page to the superadmin only", async () => {
    const spend = () => import("@/app/admin/spend/page");
    const props = { searchParams: Promise.resolve({}) };
    for (const who of ["writer", "reader", null] as const) {
      await as(who);
      await expect(show(spend, props)).rejects.toThrow("NEXT_NOT_FOUND");
    }
    await as("boss");
    await expect(show(spend, props)).resolves.toContain("Model spend");
  });
});

describe("promoting and demoting", () => {
  it("promotes a reader who has an account, and tells the superadmin when there is none", async () => {
    const { promote } = await import("@/app/admin/actions");
    await as("boss");
    expect(await promote(null, form({ email: "nobody@example.com" }))).toEqual({ error: "There is no account for nobody@example.com. Invite them instead." });
    expect(await promote(null, form({ email: emailOf("stranger") }))).toEqual({ done: `${emailOf("stranger")} is an author now.` });
    expect((await roleOf("stranger")).role).toBe("author");
    expect(await promote(null, form({ email: emailOf("stranger") }))).toEqual({ done: `${emailOf("stranger")}: nothing to change.` });
  });

  it("opens the author side the moment an account is promoted, and closes it on demotion while the worlds stay theirs", async () => {
    const { authorizeAuthor, authorizeWorld } = await import("@/src/auth/access");
    const { demote, promote } = await import("@/app/admin/actions");
    await as("reader");
    expect(await authorizeAuthor()).toMatchObject({ ok: false, reason: "not_author" });

    await as("boss");
    await promote(null, form({ email: emailOf("reader") }));
    await as("reader");
    expect(await authorizeAuthor()).toMatchObject({ ok: true });

    await as("writer");
    expect(await authorizeWorld(world, "edit", db)).toMatchObject({ ok: true });
    await as("boss");
    await demote(form({ id: people.writer }));
    expect(await roleOf("writer")).toEqual({ role: "reader", site_keys: false });
    await as("writer");
    expect(await authorizeWorld(world, "edit", db)).toMatchObject({ ok: false });
    expect(await authorizeWorld(world, "view", db)).toMatchObject({ ok: false });
    expect((await db.selectFrom("world").select("owner_id").where("id", "=", world).executeTakeFirstOrThrow()).owner_id).toBe(people.writer);
    expect(await authorizeAuthor()).toMatchObject({ ok: false });
  });

  it("lets the superadmin choose which authors build on the site's keys, and only authors", async () => {
    const { setSiteKeys } = await import("@/app/admin/actions");
    await as("boss");
    await db.updateTable("auth_user").set({ role: "author", site_keys: false }).where("id", "=", people.writer).execute();
    await setSiteKeys(form({ id: people.writer, on: "yes" }));
    expect((await roleOf("writer")).site_keys).toBe(true);
    await as("writer");
    expect(mocked.reader).toMatchObject({ canBuildOnSiteKeys: true });
    await as("boss");
    await setSiteKeys(form({ id: people.writer, on: "no" }));
    expect((await roleOf("writer")).site_keys).toBe(false);
    await setSiteKeys(form({ id: people.plain, on: "yes" }));
    expect((await roleOf("plain")).site_keys).toBe(false);
  });
});
