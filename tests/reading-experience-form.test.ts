// The candidate's reading experience form without a browser: its draft as pure steps (the reducer), and what it renders
// from the server's props. Focus, the live status and the sample pages are for the browser check.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PUBLISHED_KITS, houseKits } from "@/lib/published-looks";
import { type RecipeId, type ReadingExperienceV1, validateReadingExperience } from "@/lib/reading-experience";
import { buildCustomExperience, composeCustomKit, readingRecipes } from "@/lib/reading-recipes";
import { ReadingExperienceForm, type ReadingExperienceFormProps, initialFormState, reduceForm } from "@/app/worlds/[worldId]/stories/[candidateId]/ReadingExperienceForm";
import { faintKit } from "./kit-author-fixture";

const worldKit = structuredClone(PUBLISHED_KITS.holmes);
const recipes = readingRecipes();
const customExperiences = Object.fromEntries(recipes.map((recipe) => [recipe.id, buildCustomExperience(recipe.id, worldKit)])) as Record<RecipeId, ReadingExperienceV1>;
const bases = houseKits().flatMap(({ kit }) => {
  const composed = composeCustomKit(kit, worldKit);
  return composed ? [{ name: kit.name, kit: composed }] : [];
});

const base: ReadingExperienceFormProps = {
  storyTitle: "The Lamp",
  genre: "mystery",
  plannedChapters: 4,
  selectedIllustrationChapters: [],
  worldKit,
  recipes,
  customExperiences,
  bases,
  worldDrafts: [],
  saved: { experience: null, revision: 0 },
  published: false,
  readOnlyReason: null,
  pending: false,
  error: null,
  onDraftChange: () => {},
  onSave: () => {},
};

describe("the candidate's reading experience", () => {
  it("inherits the world's design by default, with nothing to save", () => {
    const state = initialFormState(base);
    expect(state.draft.source).toBe("world");
    expect(state.errors).toEqual([]);
    expect(state.lastValid).toMatchObject({ source: "world", recipe: null, interlude: "memory", effect: "lantern", interior: "existing" });

    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, base));
    expect(html).toMatch(/<input id="rx-mode"[^>]*checked=""/);
    expect(html).toContain("Using the world’s design. Nothing is saved for this story yet.");
    expect(html).toContain("The look of this story");
    expect(html.match(/name="rx-sample"/g)).toHaveLength(8);
    expect(html.indexOf("Use the world’s design")).toBeLessThan(html.indexOf("The Library"));
    expect(html.indexOf("Use the world’s design")).toBeLessThan(html.indexOf("Customize this story"));
    expect(html.indexOf("Customize this story")).toBeLessThan(html.indexOf("The Library"));
    for (const recipe of recipes) expect(html).toContain(recipe.label);
    expect(html).not.toContain("No suggestions have been drafted");
    expect(html).toContain("Suggestions are made and chosen on the world’s design page.");
    expect(html).not.toContain("Selected chapters");
  });

  it("shows spoiler-safe nonfinal chapter choices only when the server offers them", () => {
    const enabled = { ...base, selectedIllustrationChapters: [1, 2, 3] };
    const selectedExperience = { ...customExperiences["the-library"], interior: "selected" as const, chapters: [2] };
    const html = renderToStaticMarkup(
      createElement(ReadingExperienceForm, { ...enabled, saved: { experience: selectedExperience, revision: 1 } }),
    );
    expect(html).toContain("Selected chapters");
    expect(html).toContain("Chapter 1");
    expect(html).toContain("Chapter 3");
    expect(html).toContain("Cost and permission:");
    expect(html).not.toContain("Chapter 4</span>");

    const selected = reduceForm(initialFormState(enabled), { type: "change", patch: { interior: "selected" } }, enabled);
    expect(selected.errors).toContainEqual(expect.objectContaining({ field: "chapters" }));
    const oneSelected = reduceForm(selected, { type: "toggle-chapter", chapter: 2, checked: true }, enabled);
    expect(oneSelected.lastValid).toMatchObject({ interior: "selected", chapters: [2] });
    expect(reduceForm(oneSelected, { type: "toggle-chapter", chapter: 4, checked: true }, enabled)).toBe(oneSelected);

    const existing = reduceForm(oneSelected, { type: "change", patch: { interior: "existing" } }, enabled);
    expect(existing.draft.chapters).toEqual([]);
    expect(existing.lastValid).toMatchObject({ interior: "existing", chapters: [] });
  });

  it("choosing a recipe emits a valid custom experience", () => {
    const next = reduceForm(initialFormState(base), { type: "choose", target: { kind: "recipe", id: "gaslight" } }, base);
    expect(next.errors).toEqual([]);
    expect(next.lastValid).toMatchObject({ source: "custom", recipe: "gaslight", interlude: "casebook", effect: "lantern", interior: "existing" });
    expect(validateReadingExperience(next.lastValid, { plannedChapters: 4 }).success).toBe(true);

    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, saved: { experience: next.lastValid, revision: 1 } }));
    expect(html).toContain("The look of this story");
    expect(html).toContain('name="rx-sample"');
    expect(html).not.toContain("the paper, type and marks the world already uses");
  });

  it("reads a fine-tuned look reverted to the world's own kit as the world's design", () => {
    const original = worldKit.paper.texture;
    const tuned = reduceForm(initialFormState(base), { type: "design", path: "paper.texture", value: original === "laid" ? "wove" : "laid" }, base);
    expect(renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, saved: { experience: tuned.lastValid, revision: 1 } }))).toContain("Changed from the world’s design");
    const reverted = reduceForm(tuned, { type: "design", path: "paper.texture", value: original }, base);
    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, saved: { experience: reverted.lastValid, revision: 2 } }));
    expect(html).toContain("The world’s own paper, type and marks, as its other stories are set.");
    expect(html).not.toContain("Changed from the world’s design");
  });

  it("asks before replacing an unsaved preset or fine-tune, and keeps or replaces it deliberately", () => {
    const custom = reduceForm(initialFormState(base), { type: "choose", target: { kind: "recipe", id: "gaslight" } }, base);
    const presetAsked = reduceForm(custom, { type: "choose", target: { kind: "world" } }, base);
    expect(presetAsked.confirm).toEqual({ kind: "world" });
    expect(reduceForm(presetAsked, { type: "answer", replace: false }, base).draft.recipe).toBe("gaslight");
    expect(reduceForm(presetAsked, { type: "answer", replace: true }, base).draft.source).toBe("world");

    const tuned = reduceForm(custom, { type: "design", path: "paper.texture", value: "laid" }, base);
    const asked = reduceForm(tuned, { type: "choose", target: { kind: "world" } }, base);
    expect(asked.confirm).toEqual({ kind: "world" });
    expect(reduceForm(asked, { type: "answer", replace: false }, base).draft.kit.paper.texture).toBe("laid");

    const replaced = reduceForm(asked, { type: "answer", replace: true }, base);
    expect(replaced.draft.source).toBe("world");
    expect(replaced.confirm).toBeNull();
  });

  it("hides the effect for a quiet interlude, which holds the picture still", () => {
    const quiet = reduceForm(initialFormState(base), { type: "change", patch: { interlude: "quiet" } }, base);
    expect(quiet.draft.effect).toBe("still");
    expect(quiet.lastValid).toMatchObject({ interlude: "quiet", effect: "still" });

    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, saved: { experience: quiet.lastValid, revision: 1 } }));
    expect(html).toContain('id="rx-interlude"');
    expect(html).not.toContain('id="rx-effect"');
  });

  it("fine-tunes the full type vocabulary through the validated draft and honors its locks", () => {
    for (const [path, value] of [
      ["type.headingCase", "small-caps"],
      ["type.headingAlign", "centre"],
      ["type.figures", "lining"],
    ] as const) {
      const tuned = reduceForm(initialFormState(base), { type: "design", path, value }, base);
      expect(tuned.errors).toEqual([]);
      expect(tuned.lastValid?.kit.type[path.split(".")[1] as "headingCase" | "headingAlign" | "figures"]).toBe(value);
    }

    const lockedWorld = structuredClone(worldKit);
    lockedWorld.locks = { ...lockedWorld.locks, "type.headingCase": { open: ["as-set", "small-caps"] } };
    const lockedContext = { ...base, worldKit: lockedWorld };
    const allowed = reduceForm(initialFormState(lockedContext), { type: "design", path: "type.headingCase", value: "small-caps" }, lockedContext);
    expect(allowed.draft.kit.locks["type.headingCase"]).toEqual({ open: ["as-set", "small-caps"] });
    const outsideLock = reduceForm(initialFormState(lockedContext), { type: "design", path: "type.headingCase", value: "capitals" }, lockedContext);
    expect(outsideLock.draft.kit.locks).not.toHaveProperty("type.headingCase");
    expect(outsideLock.lastValid?.kit.type.headingCase).toBe("capitals");
    expect(outsideLock.errors).toEqual([]);
  });

  it("keeps the last valid experience when a look cannot be saved, and names the field", () => {
    const before = initialFormState(base);
    const withFaint = { ...base, worldDrafts: [{ name: "Faint", kit: faintKit(worldKit), rationale: "Too faint to read." }] };
    const bad = reduceForm(before, { type: "choose", target: { kind: "draft", index: 0 } }, withFaint);
    expect(bad.errors.map((e) => e.field)).toContain("kit.colors.ink2");
    expect(bad.lastValid).toEqual(before.lastValid);
  });

  it("shows a published experience as a fixed summary, with no controls", () => {
    const html = renderToStaticMarkup(
      createElement(ReadingExperienceForm, { ...base, saved: { experience: customExperiences.gaslight, revision: 3 }, published: true }),
    );
    expect(html).toContain("Published. The reading experience is fixed for this story.");
    expect(html).toContain("Gaslight.");
    expect(html).toContain("Readers may choose pronouns");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("Save experience");
  });

  it("shows unavailable saved chapters without calling the experience damaged, and lists frozen chapters after publication", () => {
    const selected = { ...customExperiences["the-library"], interior: "selected" as const, chapters: [1, 3] };
    const unavailable = renderToStaticMarkup(
      createElement(ReadingExperienceForm, {
        ...base,
        saved: { experience: selected, revision: 1, damaged: false, unavailable: true },
      }),
    );
    expect(unavailable).toContain("Selected chapter illustrations are unavailable right now.");
    expect(unavailable).not.toContain("Saved experience needs a replacement.");

    const published = renderToStaticMarkup(
      createElement(ReadingExperienceForm, {
        ...base,
        saved: { experience: selected, revision: 1, damaged: false, unavailable: false },
        published: true,
      }),
    );
    expect(published).toContain("Illustrations after chapters 1, 3");
    expect(published).not.toContain("<input");
  });

  it("shows the saved summary and actual block reason without calling it published", () => {
    const reason = "This world is not open to new stories. Its reading experience remains visible, but cannot be changed or published.";
    const html = renderToStaticMarkup(
      createElement(ReadingExperienceForm, {
        ...base,
        saved: { experience: customExperiences.gaslight, revision: 3 },
        readOnlyReason: reason,
      }),
    );

    expect(html).toContain("Saved reading experience.");
    expect(html).toContain(reason);
    expect(html).not.toContain("Published.");
    expect(html).not.toContain("fixed for this story");
    expect(html).not.toContain("<input");
  });

  it("lists the five original kits for both worlds, and choosing one keeps this story's settings", () => {
    for (const world of Object.values(PUBLISHED_KITS)) {
      for (const { kit } of houseKits()) expect(composeCustomKit(kit, world), `${kit.name} on ${world.name}`).not.toBeNull();
    }
    expect(renderToStaticMarkup(createElement(ReadingExperienceForm, base))).toMatch(/<select[^>]*id="rx-base"/);

    const tuned = reduceForm(initialFormState(base), { type: "change", patch: { interlude: "letters", effect: "candles", interior: "off", allowPronouns: true } }, base);
    const woodcut = bases.findIndex(({ name }) => name === "Woodcut");
    const next = reduceForm(tuned, { type: "choose", target: { kind: "base", index: woodcut } }, base);
    expect(next.confirm).toBeNull();
    expect(next.errors).toEqual([]);
    expect(next.lastValid).toMatchObject({ source: "custom", recipe: null, interlude: "letters", effect: "candles", interior: "off", allowPronouns: true });
    expect(next.lastValid?.kit).toMatchObject({ name: worldKit.name, plate: worldKit.plate, colors: bases[woodcut].kit.colors });

    const texture = next.draft.kit.paper.texture;
    const edited = reduceForm(next, { type: "design", path: "paper.texture", value: texture === "laid" ? "wove" : "laid" }, base);
    expect(reduceForm(edited, { type: "choose", target: { kind: "base", index: 0 } }, base).confirm).toEqual({ kind: "base", index: 0 });
  });

  it("keeps dirty values through a read-only transition, resets on publication or reload, and ignores pending and errors", () => {
    const props = { ...base, saved: { experience: customExperiences.gaslight, revision: 3 } };
    const start = initialFormState(props);
    const edited = reduceForm(start, { type: "change", patch: { allowPronouns: true } }, props);
    expect(edited.lastValid?.allowPronouns).toBe(true);

    const busy = { ...props, pending: true, error: "The save did not complete." };
    expect(reduceForm(edited, { type: "sync" }, busy)).toBe(edited);
    const readOnly = reduceForm(edited, { type: "sync" }, { ...props, readOnlyReason: "This world is closed." });
    expect(readOnly.draft.allowPronouns).toBe(true);
    expect(readOnly.touched).toBe(true);
    expect(reduceForm(edited, { type: "sync" }, { ...props, published: true }).lastValid).toEqual(start.lastValid);
    expect(reduceForm(edited, { type: "reset" }, props).lastValid).toEqual(start.lastValid);
  });

  it("keeps dirty values when another revision arrives, then offers the deliberate reload", () => {
    const props = { ...base, saved: { experience: customExperiences.gaslight, revision: 3 } };
    const start = initialFormState(props);
    const edited = reduceForm(start, { type: "change", patch: { allowPronouns: true } }, props);
    const changed = { ...props, saved: { experience: customExperiences["the-library"], revision: 4 } };

    const synced = reduceForm(edited, { type: "sync" }, changed);
    expect(synced.draft.allowPronouns).toBe(true);
    expect(synced.lastValid?.allowPronouns).toBe(true);
    expect(reduceForm(edited, { type: "reset" }, changed).draft.allowPronouns).toBe(false);

    const html = renderToStaticMarkup(
      createElement(ReadingExperienceForm, { ...changed, stale: true, onReload: () => {}, onDraftChange: () => {}, onSave: () => {} }),
    );
    expect(html).toContain("This story changed. Reload the saved version before publishing.");
    expect(html).toContain("Saved version changed.");
    expect(html).toContain("Reload the saved version");
  });

  it("keeps a touched draft reverted to its loaded values when another tab saves a newer revision", () => {
    const props = { ...base, saved: { experience: customExperiences.gaslight, revision: 3 } };
    const start = initialFormState(props);
    const changed = reduceForm(start, { type: "change", patch: { allowPronouns: true } }, props);
    const reverted = reduceForm(changed, { type: "change", patch: { allowPronouns: false } }, props);
    const newer = { ...props, saved: { experience: customExperiences["the-library"], revision: 4 } };

    expect(reverted.touched).toBe(true);
    expect(reverted.lastValid).toEqual(start.lastValid);
    const synced = reduceForm(reverted, { type: "sync" }, newer);
    expect(synced.draft.allowPronouns).toBe(false);
    expect(synced.lastValid).toEqual(customExperiences.gaslight);
    expect(synced.lastValid).not.toEqual(newer.saved.experience);
    expect(synced.startedFrom).toBe(start.startedFrom);
  });

  it("starts a clean form from a newer saved revision without mistaking the old baseline for a dirty draft", () => {
    const props = { ...base, saved: { experience: customExperiences.gaslight, revision: 3 } };
    const start = initialFormState(props);
    const changed = { ...props, saved: { experience: customExperiences["the-library"], revision: 4 } };

    expect(reduceForm(start, { type: "sync" }, changed).lastValid).toEqual(customExperiences["the-library"]);
  });

  it("locks the draft while a save is pending, and leaves it editable after a failed save", () => {
    const saving = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, pending: true }));
    expect(saving).toMatch(/<fieldset[^>]*disabled=""/);
    expect(saving).toContain("Saving…");

    const failed = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, error: "The save did not complete." }));
    expect(failed).not.toMatch(/<fieldset[^>]*disabled=""/);
    expect(failed).toContain("Not saved.");
  });

  it("shows server-returned issues at their controls and lets a damaged saved draft be replaced", () => {
    const issue = { field: "effect", message: "Choose a supported effect." };
    const failed = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, serverErrors: [issue] }));
    expect(failed).toContain('id="rx-effect-error"');
    expect(failed).toContain(issue.message);

    const damaged = renderToStaticMarkup(
      createElement(ReadingExperienceForm, { ...base, saved: { experience: null, revision: 2, damaged: true } }),
    );
    expect(damaged).toContain("Unsaved changes.");
    expect(damaged).toMatch(/<button[^>]*>Save experience<\/button>/);
  });

  it("keeps the inherited design available when no recipe can be composed", () => {
    const withoutRecipes = { ...base, recipes: [], customExperiences: {} };
    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, withoutRecipes));
    expect(html).toContain("Use the world’s design");
    expect(html.match(/name="rx-sample"/g)).toHaveLength(1);
    expect(html).not.toContain("Customize this story");

    const custom = reduceForm(initialFormState(withoutRecipes), { type: "design", path: "paper.texture", value: "laid" }, withoutRecipes);
    expect(custom.draft.source).toBe("custom");
    expect(custom.errors).toEqual([]);
  });
});
