// The kit editor as the server first sends it: every group has a panel, each variable its lock and effect, the drafts their
// tiles and reasons, and a kit that fails the floor is told by variable and rule. Rendered to a string; the browser check
// is for the preview and the controls' behaviour.
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VARIABLES, type Kit } from "@/lib/kit";
import { GROUP_LABELS } from "@/lib/kit-vocab";
import { houseKits, PUBLISHED_KITS } from "@/lib/published-looks";
import { VARIABLE_INFO } from "@/src/looks/variables";
import type { DraftKit } from "@/src/looks/author";
import { faintKit, holmesKit, withPath } from "./kit-author-fixture";

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => {}, redirect: () => {}, useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

/** The page as text: React's separators between adjacent strings taken out, and a short failure that does not print the whole page. */
const page = (html: string) => ({
  html: html.replace(/<!-- -->/g, ""),
  has(text: string) {
    expect(this.html.includes(text), `the editor says: ${text}`).toBe(true);
  },
  lacks(text: string) {
    expect(this.html.includes(text), `the editor does not say: ${text}`).toBe(false);
  },
});

const props = (saved: Kit, extra: Partial<Parameters<typeof import("@/app/looks/[world]/KitEditor").KitEditor>[0]> = {}) => ({
  worldId: "00000000-0000-4000-8000-000000000001",
  routeId: "holmes",
  worldName: "Baker Street",
  saved,
  source: "published",
  brief: null,
  drafts: [] as DraftKit[],
  draftingOffer: { available: true, model: "openai/gpt-6-luna", expectedCost: "about half a cent" },
  draftLimits: { budgetUsd: 0.6, authorDailyRuns: 8, worldDailyRuns: 4 },
  keyBudget: null,
  canEdit: true,
  plate: { rating: "teens" as const, era: { period: null, setting: null }, subjects: [{ name: "The rooms", details: ["A sitting room."] }], sample: true },
  previewNote: "A note.",
  ...extra,
});

const houses: DraftKit[] = houseKits().map(({ kit, character }) => ({ name: kit.name, from: "house", kit, rationale: character, reasons: {} }));

describe("the preview's page, rendered", () => {
  const preview = async (night: "day" | "night", look: Kit = holmesKit()) => {
    const { Reader } = await import("@/app/t/[slug]/read/Reader");
    const { SAMPLE_PATHS, SAMPLE_STORY, SAMPLE_TITLE } = await import("@/src/looks/sample-chapter");
    const element = createElement(Reader, {
      slug: SAMPLE_TITLE.slug,
      title: SAMPLE_TITLE,
      story: SAMPLE_STORY,
      look,
      samples: true,
      sampleData: { places: {}, paths: SAMPLE_PATHS },
      comfort: { night, step: "standard" },
    });
    return renderToString(element);
  };

  it("takes its light from the editor, not from the device or the browser: the page is set to the mode it is given", async () => {
    expect((await preview("day")).includes('data-mode="day"')).toBe(true);
    const night = await preview("night");
    expect(night.includes('data-mode="night"')).toBe(true);
    expect(night.includes('data-mode="auto"')).toBe(false);
    expect(night.includes("data-dark")).toBe(true);
  });

  it("renders each house kit in its own inks and faces, by day and at night", async () => {
    for (const { kit } of houseKits()) {
      const day = await preview("day", kit);
      expect(day.includes(kit.heading.family), kit.name).toBe(true);
      expect(day.includes(kit.body.family), kit.name).toBe(true);
      expect(day.includes(kit.colors.ground), kit.name).toBe(true);
      expect((await preview("night", kit)).includes(kit.night!.colors.ground), kit.name).toBe(true);
    }
  });

  it("renders as the editor frames it, with the key it hides draft looks under in place of a catalogue world", async () => {
    const { LivePreview } = await import("@/app/looks/[world]/preview/LivePreview");
    const { SAMPLE_PATHS, SAMPLE_STORY, SAMPLE_TITLE } = await import("@/src/looks/sample-chapter");
    const html = renderToString(createElement(LivePreview, { title: SAMPLE_TITLE, story: SAMPLE_STORY, paths: SAMPLE_PATHS, saved: holmesKit() }));
    expect(html.includes('data-mode="day"')).toBe(true);
  });
});

describe("the kit editor, rendered", () => {
  it("shows the expected price and limits before offering a draft, including the reader's monthly key budget", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const { DRAFT_AUTHOR_DAILY_RUNS, DRAFT_BUDGET_USD, DRAFT_WORLD_DAILY_RUNS } = await import("@/src/looks/draft");
    const draftLimits = { budgetUsd: DRAFT_BUDGET_USD, authorDailyRuns: DRAFT_AUTHOR_DAILY_RUNS, worldDailyRuns: DRAFT_WORLD_DAILY_RUNS };
    const out = page(renderToString(createElement(KitEditor, props(holmesKit(), { draftLimits, keyBudget: { capUsd: 12, remainingUsd: 3.25 } }))));
    out.has(`Expected cost: about half a cent for openai/gpt-6-luna; never more than $${DRAFT_BUDGET_USD.toFixed(2)} per run. Up to ${DRAFT_AUTHOR_DAILY_RUNS} runs per author and ${DRAFT_WORLD_DAILY_RUNS} per world each UTC day.`);
    out.has("Your key’s monthly limit is $12.00; $3.25 remains.");
  });

  it("explains when the selected model cannot draft and removes the draft form", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const out = page(renderToString(createElement(KitEditor, props(holmesKit(), { draftingOffer: { available: false, message: "This model cannot draft within the $0.60 limit. Choose another model for planning in Settings." } }))));
    out.has("This model cannot draft within the $0.60 limit.");
    out.lacks("Draft three kits");
  });

  it("has a panel for each group, and each variable's effect and lock", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const out = page(renderToString(createElement(KitEditor, props(holmesKit()))));
    for (const label of Object.values(GROUP_LABELS)) out.has(label);
    for (const v of VARIABLES) out.has(VARIABLE_INFO[v.path].effect.replace(/'/g, "&#x27;"));
    out.has("Fixed: the director cannot move it");
    out.has("Passes the reading checks");
    out.has("Draft three kits");
    out.has("Save the kit");
    out.has('src="/looks/holmes/preview?preview=draft"');
  });

  it("shows an open lock in words, and the drafts with their reasons and the whole-group takers", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const kit = { ...holmesKit(), locks: { "motion.tempo": { open: ["slow", "measured"] } } } as Kit;
    const drafts: DraftKit[] = [
      { name: "Lamp-black", from: "draft", kit: withPath(holmesKit(), "motion.tempo", "slow"), rationale: "It answers the fog.", reasons: { motion: "A hushed book arrives slowly." } },
      { name: "Fog proof", from: "published", kit: PUBLISHED_KITS.holmes, rationale: "The house's own.", reasons: {} },
    ];
    const out = page(renderToString(createElement(KitEditor, props(kit, { drafts, brief: { text: "rain on cobbles", dials: { warmth: 2 }, references: [] } }))));
    out.has("Open to the director: Slow, Measured");
    out.has("A: Lamp-black");
    out.lacks("B: Fog proof"); // only drafts are lettered; the published look is not a draft
    out.has("A hushed book arrives slowly.");
    out.has("Take this whole group from");
    out.has("rain on cobbles");
    out.has('<option value="2" selected="">very cold</option>');
  });

  it("tells a kit that fails the floor by variable and rule, and links to its panel", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const out = page(renderToString(createElement(KitEditor, props(faintKit(holmesKit())))));
    out.has("Not readable enough to save yet");
    expect(out.html.match(/<a href="#group-paper"[^>]*>colors\.ink2<\/a>: Secondary ink on the page is [\d.]+:1; it needs 4\.5:1/)).not.toBeNull();
  });

  it("shows the save-only light rule in the editor's live check", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const dark = {
      ...holmesKit(),
      colors: { ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
    };
    const out = page(renderToString(createElement(KitEditor, props(dark))));
    out.has("Not readable enough to save yet");
    out.has("By day, the page must be lighter than its ink.");
  });

  it("can be looked at with editing off, but not saved", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const out = page(renderToString(createElement(KitEditor, props(holmesKit(), { canEdit: false }))));
    out.has("Editing is switched off here");
    expect(out.html.match(/<fieldset class="[^"]*bare[^"]*" disabled=""/)).not.toBeNull();
  });

  it("starts from a house kit with or without a key: the house kits always, the drafting form only with one", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const noKey = page(renderToString(createElement(KitEditor, props(holmesKit(), { drafts: houses, draftingOffer: { available: false, message: "Add your own model key in Settings to draft kits." } }))));
    noKey.has("Start from a house kit");
    for (const { kit } of houseKits()) noKey.has(kit.name);
    noKey.has("Add your own model key in Settings to draft kits.");
    noKey.lacks("Draft three kits");

    const withKey = page(renderToString(createElement(KitEditor, props(holmesKit(), { drafts: houses }))));
    withKey.has("Start from a house kit");
    withKey.has("Draft three kits");
  });

  it("keeps house kits out of the lettered drafts, and saves the source it was given", async () => {
    const { KitEditor } = await import("@/app/looks/[world]/KitEditor");
    const drafts: DraftKit[] = [{ name: "Lamp-black", from: "draft", kit: withPath(holmesKit(), "motion.tempo", "slow"), rationale: "It answers the fog.", reasons: {} }, ...houses];
    const out = page(renderToString(createElement(KitEditor, props(holmesKit(), { drafts, source: "house: Plain proof" }))));
    out.has("A: Lamp-black");
    out.lacks("B: Plain proof");
    out.has('value="house: Plain proof"');
  });
});
