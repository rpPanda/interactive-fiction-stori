// The whole-world takedown form the superadmin sees on a report (app/admin/reports/forms.tsx): the scope it sends, and the
// checkbox a takedown needs, with its explanation read with it. The server check for the same scope is in moderation.test.ts.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => null }));

describe("the whole-world takedown form", () => {
  it("sends the whole-world scope and asks for a tick that the browser requires, read with an explanation that names the world", async () => {
    const { TakeDownForm } = await import("@/app/admin/reports/forms");
    const rendered = renderToStaticMarkup(createElement(TakeDownForm, { id: "11111111-1111-4111-8111-111111111111", worldName: "Lantern Row" }));
    // React puts <!-- --> between adjacent text pieces; the words themselves are what is checked.
    const html = rendered.replace(/<!--.*?-->/g, "");

    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="scope"[^>]*value="whole-world"|<input[^>]*name="scope"[^>]*type="hidden"[^>]*value="whole-world"/);
    expect(html).toMatch(/<input[^>]*name="id"[^>]*value="11111111-1111-4111-8111-111111111111"|<input[^>]*value="11111111-1111-4111-8111-111111111111"[^>]*name="id"/);

    const checkbox = /<input[^>]*type="checkbox"[^>]*>/.exec(html)?.[0] ?? "";
    expect(checkbox).toContain('name="confirm"');
    expect(checkbox).toContain('value="yes"');
    expect(checkbox).toMatch(/\brequired\b/);

    const described = /aria-describedby="([^"]+)"/.exec(checkbox)?.[1];
    expect(described).toBeTruthy();
    const explanation = new RegExp(`<p id="${described}"[^>]*>([\\s\\S]*?)</p>`).exec(html)?.[1] ?? "";
    expect(explanation).toMatch(/every story in “Lantern Row” to readers, not only the one reported/);

    expect(html).toContain("Take down the whole world");
    expect(html).toContain("Take down the whole world “Lantern Row”");
  });
});
