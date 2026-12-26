// The browser's side of the library sync, run against a fake localStorage and fake server actions.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DIRTY_KEY, editionsView, keysToClear, OWNER_KEY } from "@/src/library/keys";

type Entry = { key: string; value: string };
const server = vi.hoisted(() => ({
  pull: vi.fn<(userId: string) => Promise<{ ok: boolean; entries?: Entry[] }>>(),
  push: vi.fn<(userId: string, entries: Entry[]) => Promise<{ ok: boolean }>>(),
  signOut: vi.fn<() => Promise<{ error: { message: string } | null }>>(),
}));
vi.mock("@/app/library/actions", () => ({
  pullLibrary: (userId: string) => server.pull(userId),
  pushLibrary: (userId: string, entries: Entry[]) => server.push(userId, entries),
  forgetLibraryKey: async () => ({ ok: true }),
}));
vi.mock("@/src/auth/client", () => ({ authClient: { signOut: () => server.signOut(), useSession: () => ({ data: null, isPending: false }) } }));

import { setWholeChapter } from "@/lib/edition";
import { signOutClearing, startLibrarySync, UnsavedBooksError } from "@/lib/library-sync";

let store: Record<string, string>;
let stop: (() => void) | undefined;

function fakeStorage() {
  const items: Record<string, string> = {};
  const methods = {
    getItem: (key: string) => (Object.hasOwn(items, key) ? items[key] : null),
    setItem: (key: string, value: string) => void (items[key] = String(value)),
    removeItem: (key: string) => void delete items[key],
  };
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(items, name, { value, enumerable: false });
  return items;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const dirty = () => JSON.parse(store[DIRTY_KEY] ?? "[]") as string[];

beforeEach(() => {
  store = fakeStorage();
  const target = new EventTarget();
  vi.stubGlobal("window", {
    localStorage: store,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
  server.pull.mockReset().mockResolvedValue({ ok: true, entries: [] });
  server.push.mockReset().mockResolvedValue({ ok: true });
  server.signOut.mockReset().mockResolvedValue({ error: null });
  store[OWNER_KEY] = "u1";
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
});

describe("saving what changed", () => {
  it("still saves an edit made after an empty flush", async () => {
    stop = startLibrarySync("u1");
    await settle(); // the first sync, then a flush with nothing to push
    expect(server.push).not.toHaveBeenCalled();

    setWholeChapter(true);
    await signOutClearing();

    expect(server.push).toHaveBeenCalledWith("u1", [{ key: "eoo:whole-chapter", value: "1" }]);
    expect(store["eoo:whole-chapter"]).toBeUndefined();
  });

  it("tries a failed first sync again at the next save or sign-out, and clears only once it works", async () => {
    server.pull.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    store["eoo:current"] = "a-book";
    stop = startLibrarySync("u1");
    await settle();

    await expect(signOutClearing()).rejects.toBeInstanceOf(UnsavedBooksError);
    expect(server.signOut).not.toHaveBeenCalled();
    expect(store["eoo:current"]).toBe("a-book");

    await signOutClearing();
    expect(server.signOut).toHaveBeenCalledTimes(1);
    expect(store["eoo:current"]).toBeUndefined();
    expect(store[OWNER_KEY]).toBeUndefined();
  });
});

describe("applying a pull", () => {
  it("keeps, and keeps marked, a setting changed while the pull was pending, and takes the rest", async () => {
    store["eoo:current"] = "old";
    server.push.mockResolvedValue({ ok: false });
    server.pull.mockImplementation(async () => {
      setWholeChapter(true);
      return { ok: true, entries: [{ key: "eoo:whole-chapter", value: "" }, { key: "eoo:current", value: "new" }] };
    });
    stop = startLibrarySync("u1");
    await settle();

    expect(store["eoo:whole-chapter"]).toBe("1");
    expect(dirty()).toContain("eoo:whole-chapter");
    expect(store["eoo:current"]).toBe("new");
  });
});

describe("coming back to a tab", () => {
  it("takes what another device saved meanwhile", async () => {
    stop = startLibrarySync("u1");
    await settle();
    server.pull.mockResolvedValue({ ok: true, entries: [{ key: "eoo:whole-chapter", value: "1" }] });

    window.dispatchEvent(new Event("focus"));
    await settle();

    expect(store["eoo:whole-chapter"]).toBe("1");
    expect(server.push).not.toHaveBeenCalled();
  });
});

describe("signing out while another tab edits", () => {
  it("leaves a book changed after the final save, reports it, and clears the rest and the marker", async () => {
    store["eoo:current"] = "a-book";
    stop = startLibrarySync("u1");
    await settle();
    server.signOut.mockImplementation(async () => {
      setWholeChapter(true); // the other tab, after the final flush
      return { error: null };
    });

    expect(await signOutClearing()).toEqual(["eoo:whole-chapter"]);
    expect(store["eoo:whole-chapter"]).toBe("1");
    expect(store["eoo:current"]).toBeUndefined();
    expect(store[OWNER_KEY]).toBeUndefined();
  });

  it("splits the keys by whether they changed since the last push", () => {
    expect(keysToClear(["eoo:current", "eoo:edition:a"], ["eoo:edition:a", "eoo:edition:gone"])).toEqual({ clear: ["eoo:current"], kept: ["eoo:edition:a"] });
  });
});

describe("whose books the page may list", () => {
  it.each([
    ["an anonymous browser, signed out", null, { pending: false, userId: null }, "all"],
    ["an anonymous browser, session still loading", "", { pending: true, userId: null }, "all"],
    ["this account's browser", "u1", { pending: false, userId: "u1" }, "all"],
    ["another account's leftovers", "u1", { pending: false, userId: "u2" }, "none"],
    ["an account's browser, signed out", "u1", { pending: false, userId: null }, "none"],
    ["an account's browser, session still loading", "u1", { pending: true, userId: null }, "loading"],
  ] as const)("%s", (_name, marker, session, view) => {
    expect(editionsView(marker, session)).toBe(view);
  });
});
