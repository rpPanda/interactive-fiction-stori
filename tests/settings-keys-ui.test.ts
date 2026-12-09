import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/settings/actions", () => ({ deleteKey: vi.fn(), saveKey: vi.fn(), testKey: vi.fn() }));
const { KeyActions } = await import("@/app/settings/KeyForms");

describe("what can be done with a saved key", () => {
  it("offers delete for a key that cannot be opened, and test only for one that can", () => {
    const unreadable = renderToStaticMarkup(createElement(KeyActions, { readable: false }));
    expect(unreadable).toContain("Delete this key");
    expect(unreadable).not.toContain("Test this key");
    const readable = renderToStaticMarkup(createElement(KeyActions, { readable: true }));
    expect(readable).toContain("Delete this key");
    expect(readable).toContain("Test this key");
  });
});
