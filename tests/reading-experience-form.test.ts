// The candidate's reading experience form without a browser: its draft as pure steps (the reducer), and what it renders
// from the server's props. Focus, the live status and the sample pages are for the browser check.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { type RecipeId, type ReadingExperienceV1, validateReadingExperience } from "@/lib/reading-experience";
import { buildCustomExperience, readingRecipes } from "@/lib/reading-recipes";
import { ReadingExperienceForm, type ReadingExperienceFormProps, initialFormState, reduceForm } from "@/app/worlds/[worldId]/stories/[candidateId]/ReadingExperienceForm";
import { faintKit } from "./kit-author-fixture";

const worldKit = structuredClone(PUBLISHED_KITS.holmes);
const recipes = readingRecipes();
const customExperiences = Object.fromEntries(recipes.map((recipe) => [recipe.id, buildCustomExperience(recipe.id, worldKit)])) as Record<RecipeId, ReadingExperienceV1>;

const base: ReadingExperienceFormProps = {
  storyTitle: "The Lamp",
  genre: "mystery",
  plannedChapters: 4,
  worldKit,
  recipes,
  customExperiences,
  worldDrafts: [],
  saved: { experience: null, revision: 0 },
  readOnly: false,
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
  });

  it("choosing a recipe emits a valid custom experience", () => {
    const next = reduceForm(initialFormState(base), { type: "choose", target: { kind: "recipe", id: "gaslight" } }, base);
    expect(next.errors).toEqual([]);
    expect(next.lastValid).toMatchObject({ source: "custom", recipe: "gaslight", interlude: "casebook", effect: "lantern", interior: "existing" });
    expect(validateReadingExperience(next.lastValid, { plannedChapters: 4 }).success).toBe(true);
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

  it("asks before switching back to the world when fine-tuning is unsaved, and only then", () => {
    const custom = reduceForm(initialFormState(base), { type: "choose", target: { kind: "recipe", id: "gaslight" } }, base);
    expect(reduceForm(custom, { type: "choose", target: { kind: "world" } }, base).confirm).toBeNull();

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

  it("keeps the last valid experience when a look cannot be saved, and names the field", () => {
    const before = initialFormState(base);
    const withFaint = { ...base, worldDrafts: [{ name: "Faint", kit: faintKit(worldKit), rationale: "Too faint to read." }] };
    const bad = reduceForm(before, { type: "choose", target: { kind: "draft", index: 0 } }, withFaint);
    expect(bad.errors.map((e) => e.field)).toContain("kit.colors.ink2");
    expect(bad.lastValid).toEqual(before.lastValid);
  });

  it("shows a published experience as a summary, with no controls", () => {
    const html = renderToStaticMarkup(createElement(ReadingExperienceForm, { ...base, saved: { experience: customExperiences.gaslight, revision: 3 }, readOnly: true }));
    expect(html).toContain("Published. Read only.");
    expect(html).toContain("Gaslight.");
    expect(html).toContain("Readers may choose pronouns");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("Save experience");
  });
});
