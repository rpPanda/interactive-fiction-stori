// The telling profile (plan/book-engine/c-author-and-narrator.md, C1 to C9): the four modes converted, a chapter with
// sections in different tellers and forms, what a teller could not know refused, accounts kept as claims, and the
// reader's narration settings reaching the writer. Models are never called.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { narrationChoices, narrationTerms, tellerLabel, tellerValue } from "@/app/t/[slug]/edition/terms";
import { briefOf, TELLING_SCENARIOS, withTelling } from "@/eval/prose-bench/telling";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { briefFor } from "@/src/story/director";
import { validatePlan } from "@/src/story/headless";
import { leakTellingPrompt } from "@/src/story/leaks";
import { acceptFact, cannotConfirm, claimOutcomes, recordClaimsPrompt, type ClaimVerdict } from "@/src/story/memory/record";
import { evidenceLine, factLine, inChapterOrder } from "@/src/story/memory/recall";
import {
  chapterForm,
  checkPlan,
  isAccount,
  narrationToBegin,
  profileOf,
  tellerOptions,
  tellingProfileProblems,
  type ChapterTelling,
  type PlannedSection,
  type StoryPlan,
  type TellingProfile,
} from "@/src/story/plan";
import { applyStory, emptyStory, replayStory, StoryOperationRejected, takeAction, type Settings, type StoryOperation, type StoryOperationBody, type StoryState } from "@/src/story/state";
import { chapterContext } from "@/src/story/telling/context";
import { Brief } from "@/src/story/brief";
import { codeGrade, gradeSectionsPrompt, gradePrompt } from "@/src/story/grade";
import { briefSectionProblems } from "@/src/story/plan";
import { accountOf, claimantOf, sectionProblems, spanOf, toldIn } from "@/src/story/telling/accounts";
import { choicesPromptFor } from "@/src/story/telling/choices";
import { DERIVED_FROM } from "@/src/story/prompt-version";
import { knownTo } from "@/src/story/telling/knowledge";
import { releasable } from "@/src/story/telling/polish";
import { polishPrompt, rewritePrompt, rewriteTellingPrompt, writerPrompt } from "@/src/story/telling/prompt";
import { markedParagraph, parseMark, plainChapter, sectionIndexes, separateMarks } from "@/src/story/telling/typeset";
import { wholeParagraphs } from "@/src/story/telling/write";
import { Terms } from "@/src/story/terms";
import { documentMakers, wholeTeller, type BriefSection, type CoverRef, type PlanDocument } from "@/src/story/plan";

const hero = SETTINGS.protagonist.name;
const mystery = getPack("genre", "mystery", 1)!;
const world = { id: "w", name: "Holmes", rating: null, profile: [{ field: "period", text: "Victorian" }], voice: [], characters: [], places: [] } as never;
const at = (plan: StoryPlan, keys: string[] = [], settings: Settings = SETTINGS): StoryState => keys.reduce<StoryState>((s, k) => takeAction(s, k), { ...emptyStory(), plan, settings });

const WORLD_VOICE = { pack: { id: "world-voice", version: 1 }, voice: null };
const profile = (over: Partial<TellingProfile["narrator"]> & { form?: TellingProfile["form"]; author?: TellingProfile["author"] }): TellingProfile => ({
  author: over.author ?? WORLD_VOICE,
  form: over.form ?? "prose",
  narrator: {
    teller: { kind: "protagonist", name: null, howTheyKnow: "witnessed", source: null },
    person: 3,
    tense: "past",
    distance: "close",
    vantage: "immediate",
    reliability: "reliable",
    ...over,
  },
});

/** Chapter 1 as a diary entry of Hester's, Dr. Watson's statement of what he saw, and the editor who sets the papers in order. */
const THREE: ChapterTelling = {
  chapter: 1,
  telling: null,
  closed: [],
  sections: [
    {
      telling: profile({ person: 1, form: "diary", author: { pack: { id: "hardboiled", version: 1 }, voice: "plain and hurried, in pencil" } }),
      covers: [{ kind: "beat", index: 0 }, { kind: "beat", index: 1 }],
      mark: { kind: "form", text: null },
      foreshadow: [],
    },
    {
      telling: profile({ teller: { kind: "third-party", name: "Dr. Watson", howTheyKnow: "witnessed", source: null }, person: 1, form: "testimony", reliability: "partial" }),
      covers: [{ kind: "beat", index: 2 }, { kind: "beat", index: 3 }],
      mark: { kind: "heading", text: "Dr. Watson" },
      foreshadow: [],
    },
    {
      telling: profile({ teller: { kind: "frame", name: null, howTheyKnow: "omniscient", source: null }, person: 1, form: "document", vantage: "retrospective", distance: "far" }),
      covers: [{ kind: "beat", index: 4 }],
      mark: { kind: "break", text: null },
      foreshadow: ["Nothing in the papers yet told what Saturday would bring."],
    },
  ],
};
const told = (over: Partial<StoryPlan> = {}): StoryPlan => ({ ...PLAN, tellings: [THREE], ...over });
const withSection = (i: number, over: Partial<PlannedSection>, base = THREE): StoryPlan => ({ ...PLAN, tellings: [{ ...base, sections: base.sections.map((s, j) => (j === i ? { ...s, ...over } : s)) }] });
const problemsOf = (plan: StoryPlan) => tellingProfileProblems(plan, mystery);

describe("the four telling modes, as a telling profile", () => {
  const base = PLAN.telling!;
  const second = { name: "Dr. Watson", about: "Holmes's friend, a doctor." };

  it("converts each mode to a teller, a person and a form, and the reader's settings lay over them", () => {
    const close = profileOf(base, hero, 1, "third");
    expect(close.narrator).toMatchObject({ teller: { kind: "protagonist", name: null }, person: 3, tense: "past", vantage: "immediate" });
    expect(close.form).toBe("prose");
    expect(profileOf(base, hero, 1, "second").narrator.person).toBe(2);
    const alternating = { ...base, mode: "alternating" as const, viewpoints: [base.viewpoints[0], second] };
    expect([1, 2, 3].map((n) => profileOf(alternating, hero, n, "third").narrator.teller.name)).toEqual([null, "Dr. Watson", null]);
    expect(profileOf(alternating, hero, 2, "third").narrator.teller.kind).toBe("cast");
    const narrator = { ...base, mode: "narrator" as const, viewpoints: [base.viewpoints[0], second] };
    expect(profileOf(narrator, hero, 1, "third").narrator).toMatchObject({ teller: { kind: "cast", name: "Dr. Watson", howTheyKnow: "witnessed" }, person: 1 });
    expect(profileOf({ ...base, mode: "time-jumps", span: "Across years" }, hero, 2, "third").narrator.teller.kind).toBe("protagonist");
    const asked = { tense: "present" as const, teller: { kind: "chronicler" as const, name: "Dr. Watson" }, author: { id: "gothic", version: 1 } };
    expect(profileOf(base, hero, 1, "third", asked).narrator).toMatchObject({ teller: { kind: "chronicler", name: "Dr. Watson", howTheyKnow: "told-by", source: hero }, person: 1, tense: "present", vantage: "retrospective" });
    expect(profileOf(base, hero, 1, "third", asked).author.pack.id).toBe("gothic");
  });

  it("changes nothing for a plan that has no tellings: the same plan problems, the same brief, no sections", () => {
    expect(tellingProfileProblems(PLAN, mystery)).toEqual([]);
    expect(checkPlan(PLAN)).toEqual([]);
    for (const mode of ["close", "alternating", "narrator"] as const) {
      const plan: StoryPlan = { ...PLAN, telling: mode === "close" ? base : { ...base, mode, viewpoints: [base.viewpoints[0], second] } };
      for (const keys of [[], ["follow-ned"]]) {
        const brief = briefFor(at(plan, keys));
        expect(brief.sections).toBeUndefined();
        expect(Object.keys(brief)).toEqual(["chapter", "setting", "present", "must", "should", "may", "mustNot", "hook", "targetWords", "wordRange"]);
      }
    }
  });
});

describe("a chapter told in three sections: a diary, a third-party witness and the frame", () => {
  it("passes the plan's checks and every route's brief, and the brief gives each section what it lands and who knows it", () => {
    expect(checkPlan(told())).toEqual([]);
    expect(validatePlan(told(), SETTINGS)).toEqual([]);
    const brief = briefFor(at(told()));
    expect(brief.sections).toHaveLength(3);
    const [diary, witness, frame] = brief.sections!;
    expect(diary).toMatchObject({ knower: hero, howTheyKnow: "witnessed", mark: { kind: "form" }, minWords: mystery.telling.minSectionWords });
    expect(witness).toMatchObject({ knower: "Dr. Watson", howTheyKnow: "witnessed", mark: { kind: "heading", text: "Dr. Watson" } });
    expect(frame).toMatchObject({ knower: null, howTheyKnow: "omniscient" });
    // Chapter 1 has no outcome and five beats: each section lands its own, and every must item is landed.
    expect(brief.must).toHaveLength(5);
    expect(brief.sections!.map((s) => s.covers)).toEqual([[0, 1], [2, 3], [4]]);
    expect(witness.telling.narrator.teller.kind).toBe("third-party");
    expect(brief.present).toContain("Dr. Watson");
  });

  it("builds one voice sheet per section, and the writer's prompt is the new one with the chapter as one call", () => {
    const state = at(told(), [], { ...SETTINGS, narration: { tense: "past", teller: { kind: "protagonist", name: null }, author: { id: "world-voice", version: 1 } } });
    const ctx = chapterContext(state, briefFor(state), world, [], "so far", false);
    const sections = ctx.voice.telling!.sections!;
    expect(sections).toHaveLength(3);
    expect(sections[0].voice.join("\n")).toContain("Form: a diary");
    expect(sections[0].voice.join("\n")).toContain("Author: Hardboiled");
    expect(sections[0].voice.join("\n")).toContain("plain and hurried, in pencil");
    expect(sections[1].voice.join("\n")).toContain("Dr. Watson is a witness outside the plot");
    expect(sections[1].voice.join("\n")).toContain("Form: a statement taken down");
    expect(sections[1].opens).toBe("@heading Dr. Watson");
    expect(sections[2].voice.join("\n")).toContain("frame");
    expect(sections[2].opens).toBe("@break");
    expect(sections[2].foreshadow).toEqual(["Nothing in the papers yet told what Saturday would bring."]);
    // The voice of one section is not in another's.
    expect(sections[1].voice.join("\n")).not.toContain("Form: a diary");
    expect(sections[0].voice.join("\n")).not.toContain("Dr. Watson is a witness");
    const prompt = writerPrompt(ctx);
    expect([prompt.id, prompt.version]).toEqual(["telling.chapter", 90]);
    expect(prompt.prompt).toContain('<section number="2" of="3">');
    expect(prompt.prompt).toContain("Lands must items: 3, 4.");
    expect(prompt.prompt).toContain("1. Hester comes without an appointment");
    expect(prompt.system).toContain("You are a novelist writing one chapter of a novel for one reader.");
    expect(prompt.system).toContain("follow each section's own voice sheet");
    expect(prompt.system).toContain("@heading, @date, @salutation, @signature or @break mark lines");
    expect(prompt.prompt).toContain("Sections: this chapter changes teller, form or author inside itself");
    // Stories begun before use the same current writer prompt.
    const old = chapterContext(at(PLAN), briefFor(at(PLAN)), world, [], "so far", false);
    expect(writerPrompt(old).version).toBe(90);
    expect(old.voice.telling).toBeUndefined();
  });

  it("gives the polish of a whole draft and the rewrite of flagged paragraphs ids of their own", () => {
    const ctx = chapterContext(at(PLAN), briefFor(at(PLAN)), world, [], "", false);
    const state = at(told());
    const sectioned = chapterContext(state, briefFor(state), world, [], "", false);
    expect([polishPrompt(ctx, "d", []).id, polishPrompt(ctx, "d", []).version]).toEqual(["telling.polish", 6]);
    expect([polishPrompt(sectioned, "d", []).id, polishPrompt(sectioned, "d", []).version]).toEqual(["telling.polish", 7]);
    expect([rewritePrompt.id, rewritePrompt.version, rewriteTellingPrompt.id, rewriteTellingPrompt.version]).toEqual(["telling.polish.rewrite", 6, "telling.polish.rewrite", 7]);
  });

  it("polishes a flagged paragraph in the voice sheet of its section, and never flags a mark", () => {
    const state = at(told());
    const ctx = chapterContext(state, briefFor(state), world, [], "", false);
    const paragraphs = ["@date 3 March", "A diary line.", "@heading Dr. Watson", "Q. Who?", "A. A testament to it."];
    expect(sectionIndexes(paragraphs)).toEqual([0, 0, 1, 1, 1]);
    const text = rewriteTellingPrompt.render({ context: ctx, flagged: [{ index: 4, paragraph: paragraphs[4], before: paragraphs[3], after: null, hits: [{ label: "x", count: 1, examples: ["a testament to"] }], section: 2 }] });
    expect(text).toContain('<section_voice number="2">');
    expect(text).toContain("Form: a statement taken down");
    expect(text).not.toContain("Form: a diary");
    expect(releasable(["@heading A testament to Watson", "Fine."])).toBe(2);
  });
});

describe("a teller cannot report what they could not know", () => {
  const closed = (to: string[]): ChapterTelling => ({ ...THREE, closed: [{ item: { kind: "beat", index: 2 }, knownTo: to }] });

  it("refuses a witness section that lands what happened where only others could know it", () => {
    expect(problemsOf({ ...PLAN, tellings: [closed(["protagonist", "holmes"])] }).join("\n")).toContain("Dr. Watson could not have known beat 3");
    expect(problemsOf({ ...PLAN, tellings: [closed(["protagonist", "holmes", "watson"])] })).toEqual([]);
    expect(checkPlan({ ...PLAN, tellings: [closed(["protagonist", "holmes"])] }).length).toBeGreaterThan(0);
  });

  it("refuses a witness who was not on stage in the chapter, whatever route led there", () => {
    const farrant = { kind: "third-party" as const, name: "Mr. Farrant", howTheyKnow: "witnessed" as const, source: null };
    expect(problemsOf(withSection(1, { telling: profile({ teller: farrant, person: 1, form: "testimony" }) })).join("\n")).toContain("not on stage in chapter 1");
    // Mr. Farrant is brought on stage by no action that leads to chapter 2, so even where one route has him there, another has not.
    const bringsLisle = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "search-room" ? { ...a, present: [...a.present, "farrant"] } : a)) };
    expect(problemsOf({ ...bringsLisle, tellings: [{ ...THREE, chapter: 2 }] }).join("\n")).toContain("not on stage in chapter 2");
  });

  it("refuses, on the route taken, a meeting that only an untaken branch gives", () => {
    const farrantTold = { kind: "third-party" as const, name: "Mr. Farrant", howTheyKnow: "told-by" as const, source: hero };
    const route = (plan: StoryPlan) => validatePlan(plan, SETTINGS).join("\n");
    // Chapter 1: Mr. Farrant has met the protagonist in no chapter up to it.
    expect(route(withSection(1, { telling: profile({ teller: farrantTold, person: 1, form: "testimony" }) }))).toContain("whom no chapter up to 1 puts on stage with them");
    // In the story's own chapter 3, Mr. Farrant is on stage with her: told by her there is fine.
    const late = (teller: typeof farrantTold): StoryPlan => ({ ...PLAN, tellings: [{ chapter: 3, telling: null, closed: [], sections: [{ telling: profile({ person: 1, form: "diary" }), covers: [{ kind: "beat", index: 0 }], mark: { kind: "form", text: null }, foreshadow: [] }, { telling: profile({ teller, person: 1, form: "testimony" }), covers: [{ kind: "beat", index: 1 }], mark: { kind: "heading", text: "Mr. Farrant" }, foreshadow: [] }] }] });
    expect(route(late(farrantTold))).not.toContain("puts on stage with them");
    // Two chapters back he was not: Hurd's shop (chapter 2) has Lisle (and Ned on one route) and no Farrant.
    const ch2 = (teller: typeof farrantTold, source: string): StoryPlan => ({ ...late({ ...teller, source }), tellings: [{ ...late(teller).tellings![0], chapter: 2 }] });
    expect(route(ch2(farrantTold, "Mr. Edmund Lisle"))).toContain("whom no chapter up to 2 puts on stage with them");
  });

  it("lets a section read only a document the plan has, once it has come to hand on the route, and land only what it holds", () => {
    const route = (plan: StoryPlan) => validatePlan(plan, SETTINGS).join("\n");
    const letter: PlanDocument = { key: "debt-letter", title: "the creditor's letter", author: null, authorSource: null, holds: [{ chapter: 2, item: { kind: "beat", index: 1 } }, { chapter: 2, item: { kind: "reveal", key: "debt-letter" } }], obtainedBy: { kind: "reveal", chapter: null, key: "debt-letter" } };
    const draft: PlanDocument = { key: "draft", title: "Hester's draft settlement", author: null, authorSource: null, holds: [{ chapter: 2, item: { kind: "beat", index: 1 } }], obtainedBy: { kind: "chapter", chapter: 1, key: null } };
    const editor = (source: string) => ({ kind: "frame" as const, name: null, howTheyKnow: "read" as const, source });
    // Chapter 2: Hester's diary, then the editor setting out what a document holds; the diary takes what no one else may tell.
    const reading = (documents: PlanDocument[], source: string, covers: CoverRef[] = [{ kind: "beat", index: 1 }]): StoryPlan => ({
      ...PLAN,
      documents,
      tellings: [{ chapter: 2, telling: null, closed: [], sections: [{ telling: profile({ person: 1, form: "diary" }), covers: [{ kind: "beat", index: 0 }], mark: { kind: "form", text: null }, foreshadow: [] }, { telling: profile({ teller: editor(source), person: 1, form: "document" }), covers, mark: { kind: "break", text: null }, foreshadow: [] }] }],
    });
    // A document that comes to hand with a chapter is in hand on every route that reaches it, and lands what it holds.
    expect(route(reading([draft], "draft"))).toBe("");
    // The words of a cast sheet or a beat are not a document: a source the plan has no document for is refused, whatever it says.
    expect(route(reading([draft], "the dead man's ledger"))).toContain('the document "the dead man\'s ledger" is not one of the plan\'s documents');
    expect(route(reading([draft], "Hester's draft settlement"))).toContain("is not one of the plan's documents");
    // It lands only what it holds: a beat it does not hold is told by no one who read it.
    expect(route(reading([draft], "draft", [{ kind: "beat", index: 0 }]))).toContain("could not have known beat 1: it is not among what Hester's draft settlement holds");
    // A clue found by an action is a document only on the routes that took it: the route [follow-ned] never has it.
    const refused = route(reading([letter], "debt-letter"));
    expect(refused).toContain("the creditor's letter has not come to hand on the route [follow-ned] (it comes when the reveal \"debt-letter\" is found)");
    expect(refused).toContain("on the route [ask-lisle]");
    expect(refused).not.toContain("on the route [search-room]");
    // Nor is one that comes to hand later, or by an action not taken.
    const later: PlanDocument = { ...draft, obtainedBy: { kind: "chapter", chapter: 3, key: null } };
    expect(route(reading([later], "draft"))).toContain("Hester's draft settlement has not come to hand on the route [search-room] (it comes in chapter 3)");
    const byAction: PlanDocument = { ...draft, obtainedBy: { kind: "action", chapter: null, key: "ask-lisle" } };
    expect(route(reading([byAction], "draft"))).toContain("has not come to hand on the route [follow-ned] (it comes when the action \"ask-lisle\" is taken)");
    // And a section that reads is given no must item its document does not hold, though no section was planned to land it.
    const brief = briefFor(at(reading([draft], "draft"), ["follow-ned"]));
    const readers = brief.sections![1].covers;
    expect(readers).toEqual([brief.items!.findIndex((i) => i.kind === "beat" && i.index === 1)]);
    // The plan's documents are checked as the plan: unique, and every event and item they name exists.
    const bad: PlanDocument = { key: "draft", title: "d", author: null, authorSource: null, holds: [{ chapter: 9, item: { kind: "beat", index: 0 } }, { chapter: 2, item: { kind: "beat", index: 9 } }, { chapter: 2, item: { kind: "reveal", key: "nothing" } }], obtainedBy: { kind: "reveal", chapter: null, key: "never-found" } };
    const problems = problemsOf(reading([draft, bad], "draft")).join("\n");
    for (const part of ["is in the plan twice", "which the plan does not have", "which the story does not have", "holds beat 10 of chapter 2"]) expect(problems).toContain(part);
    // The writer is told what the document is called, not its key.
    const state = at(reading([draft], "draft"), ["follow-ned"], { ...SETTINGS, narration: { tense: "past", teller: { kind: "protagonist", name: null }, author: { id: "world-voice", version: 1 } } });
    expect(chapterContext(state, briefFor(state), world, [], "so far", false).voice.telling!.sections![1].voice.join("\n")).toContain("tells only what is in Hester's draft settlement");
  });

  it("keys each branch's outcome by the action that produces it: a document holds one branch's outcome and tells no other's", () => {
    const route = (plan: StoryPlan) => validatePlan(plan, SETTINGS).join("\n");
    const outcome = (action: string) => ({ chapter: 2, item: { kind: "outcome" as const, action } });
    const held = (...actions: string[]): PlanDocument => ({ key: "draft", title: "Hester's draft settlement", author: null, authorSource: null, holds: [{ chapter: 2, item: { kind: "beat", index: 1 } }, ...actions.map(outcome)], obtainedBy: { kind: "chapter", chapter: 1, key: null } });
    const editor = { kind: "frame" as const, name: null, howTheyKnow: "read" as const, source: "draft" };
    const reading = (doc: PlanDocument, covers: CoverRef[]): StoryPlan => ({
      ...PLAN,
      documents: [doc],
      tellings: [{ chapter: 2, telling: null, closed: [], sections: [{ telling: profile({ person: 1, form: "diary" }), covers: [{ kind: "beat", index: 0 }], mark: { kind: "form", text: null }, foreshadow: [] }, { telling: profile({ teller: editor, person: 1, form: "document" }), covers, mark: { kind: "break", text: null }, foreshadow: [] }] }],
    });
    const everyBranch = held("search-room", "follow-ned", "ask-lisle");
    // Held on one branch alone, a document tells that branch's outcome and not the others', though the cover says only "the outcome".
    const generic: CoverRef[] = [{ kind: "outcome" }, { kind: "beat", index: 1 }];
    const oneBranch = route(reading(held("search-room"), generic));
    const outcomeOf = (key: string) => PLAN.actions.find((a) => a.key === key)!.outcome.slice(0, 20);
    expect(oneBranch).toContain(`cannot tell must item 1 ("${outcomeOf("follow-ned")}`);
    expect(oneBranch).toContain(`cannot tell must item 1 ("${outcomeOf("ask-lisle")}`);
    expect(oneBranch).not.toContain(outcomeOf("search-room"));
    expect(oneBranch).toContain("it is not among what Hester's draft settlement holds");
    // A document available on every branch tells the outcome of the one taken, and each route's brief says which that is.
    expect(route(reading(everyBranch, generic))).toBe("");
    for (const key of ["search-room", "follow-ned", "ask-lisle"]) {
      const brief = briefFor(at(reading(everyBranch, generic), [key]));
      expect(brief.items![0]).toEqual({ kind: "outcome", action: key });
      expect(brief.sections![1].covers).toContain(0);
    }
    // A section that names an action's outcome has nothing to land on another route, and is not there.
    const named = reading(everyBranch, [{ kind: "outcome", action: "search-room" }, { kind: "beat", index: 1 }]);
    expect(briefFor(at(named, ["search-room"])).sections![1].covers).toContain(0);
    expect(briefFor(at(named, ["follow-ned"])).sections![1].covers).not.toContain(0);
    // What no section is planned to land goes to a teller who can tell it, and a document that holds one branch's outcome is not given another's.
    const unlanded = reading(held("search-room"), [{ kind: "beat", index: 1 }]);
    expect(route(unlanded)).toBe("");
    for (const key of ["search-room", "follow-ned"]) expect(briefFor(at(unlanded, [key])).sections!.map((s) => s.covers.includes(0))).toEqual([true, false]);
    // And every must item of the brief is landed by someone.
    const leftover = briefFor(at(unlanded, ["follow-ned"])).must.map((_, i) => briefFor(at(unlanded, ["follow-ned"])).sections!.filter((s) => s.covers.includes(i)).length);
    expect(leftover.every((n) => n >= 1)).toBe(true);
    // A document that holds an outcome names whose, and an action that leads there.
    const unnamed = route(reading({ ...held(), holds: [...held().holds, { chapter: 2, item: { kind: "outcome" } }] }, [{ kind: "beat", index: 1 }]));
    expect(unnamed).toContain("without saying whose");
    expect(route(reading(held("accuse-hurd"), [{ kind: "beat", index: 1 }]))).toContain('holds the outcome of "accuse-hurd", which no action leading to chapter 2 has');
    // The closed list is by branch too: events kept from a teller on one branch are not kept on another.
    const closed = (action: string): StoryPlan => ({ ...reading(everyBranch, [{ kind: "beat", index: 1 }]), tellings: [{ ...reading(everyBranch, []).tellings![0], sections: [{ ...reading(everyBranch, []).tellings![0].sections[0], covers: [{ kind: "beat", index: 0 }, { kind: "outcome", action }] }, reading(everyBranch, [{ kind: "beat", index: 1 }]).tellings![0].sections[1]], closed: [{ item: { kind: "outcome", action: "follow-ned" }, knownTo: ["ned"] }] }] });
    expect(route(closed("follow-ned"))).toContain("could not have known the outcome of \"follow-ned\"");
    expect(route(closed("search-room"))).toBe("");
  });

  it("refuses a route on which a section's teller could not tell a must item, even one no section was planned to land", () => {
    const lisle = { kind: "cast" as const, name: "Mr. Edmund Lisle", howTheyKnow: "witnessed" as const, source: null };
    const two = (closed: ChapterTelling["closed"]): StoryPlan => ({
      ...PLAN,
      tellings: [
        {
          chapter: 2,
          telling: null,
          closed,
          sections: [
            { telling: profile({ teller: lisle, person: 1, form: "testimony", reliability: "partial" }), covers: [{ kind: "beat", index: 0 }], mark: { kind: "heading", text: "Mr. Lisle" }, foreshadow: [] },
            { telling: profile({ teller: lisle, person: 1, form: "letter", reliability: "partial" }), covers: [{ kind: "beat", index: 1 }], mark: { kind: "form", text: null }, foreshadow: [] },
          ],
        },
      ],
    });
    const closedToHer: ChapterTelling["closed"] = [{ item: { kind: "reveal", key: "green-ink" }, knownTo: ["protagonist"] }];
    expect(validatePlan(two([]), SETTINGS)).toEqual([]);
    // Only the protagonist found the green ink: neither of Mr. Lisle's sections could tell it, and no one else tells.
    const refused = validatePlan(two(closedToHer), SETTINGS).join("\n");
    expect(refused).toContain("chapter 2: must item 3");
    expect(refused).toContain("is landed by no section whose teller could tell it");
    // The brief on the route that does not find it is whole.
    expect(briefFor(at(two(closedToHer), ["ask-lisle"])).sections!.flatMap((s) => s.covers).sort()).toEqual([0, 1, 2, 3]);
    // And a diary in front of Lisle takes what he could not.
    const withDiary = two(closedToHer);
    withDiary.tellings![0].sections.unshift(THREE.sections[0]);
    withDiary.tellings![0].sections[0] = { ...THREE.sections[0], covers: [{ kind: "beat", index: 0 }] };
    withDiary.tellings![0].sections[1] = { ...withDiary.tellings![0].sections[1], covers: [{ kind: "beat", index: 1 }] };
    expect(validatePlan(withDiary, SETTINGS)).toEqual([]);
    const brief = briefFor(at(withDiary, ["follow-ned"]));
    const green = brief.items!.findIndex((i) => i.kind === "reveal" && i.key === "green-ink");
    expect(brief.sections!.map((s) => s.covers.includes(green))).toEqual([true, false, false]);
  });

  it("refuses a third party who is a suspect or holds a part, a culprit who tells, and a witness who foreshadows without looking back", () => {
    const lisle = { kind: "third-party" as const, name: "Mr. Edmund Lisle", howTheyKnow: "witnessed" as const, source: null };
    expect(problemsOf(withSection(1, { telling: profile({ teller: lisle, person: 1 }) })).join("\n")).toContain("is a suspect");
    const hurd = { kind: "cast" as const, name: "Mr. Josiah Hurd", howTheyKnow: "witnessed" as const, source: null };
    expect(problemsOf(withSection(1, { telling: profile({ teller: hurd, person: 1 }) })).join("\n")).toContain("is the answer to the story's question");
    expect(problemsOf(withSection(1, { foreshadow: ["Had he known."] })).join("\n")).toContain("only a retrospective teller may foreshadow");
    expect(problemsOf(withSection(1, { telling: profile({ teller: { kind: "frame", name: null, howTheyKnow: "witnessed", source: null }, person: 1 }) })).join("\n")).toContain("a frame voice was not on stage");
  });

  it("holds the genre's limits and its favoured switches: sections per chapter, room for them, only switches the genre likes", () => {
    const five = { ...THREE, sections: [...THREE.sections, THREE.sections[0], THREE.sections[1]] };
    expect(problemsOf({ ...PLAN, tellings: [five] }).join("\n")).toContain("at most 4 a chapter");
    const same = withSection(1, { telling: THREE.sections[0].telling });
    expect(problemsOf(same).join("\n")).toContain("told the same way");
    const moved = withSection(2, { telling: profile({ teller: { kind: "frame", name: null, howTheyKnow: "omniscient", source: null }, person: 1, form: "document", tense: "present" }), foreshadow: [] });
    expect(problemsOf(moved)).toEqual([]);
    const tight = { ...mystery, telling: { ...mystery.telling, switches: ["teller:frame"] } };
    expect(tellingProfileProblems(told(), tight).join("\n")).toContain('does not favour a switch "teller:third-party"');
    const none = { ...mystery, telling: { ...mystery.telling, maxSections: 1 } };
    expect(tellingProfileProblems(told(), none).join("\n")).toContain("at most 1 a chapter");
    expect(tellingProfileProblems(told(), { ...mystery, telling: { ...mystery.telling, minSectionWords: 700 } }).join("\n")).toContain("do not fit");
  });
});

describe("misreadings and foreshadowing come from the plan", () => {
  // Chapter 2: Hester's diary, then Mr. Lisle's statement, an unreliable teller who misreads the unbolted door.
  const lisle = { kind: "cast" as const, name: "Mr. Edmund Lisle", howTheyKnow: "witnessed" as const, source: null };
  const chapterTwo = (reliability: "reliable" | "unreliable"): ChapterTelling => ({
    chapter: 2,
    telling: null,
    closed: [],
    sections: [
      { telling: THREE.sections[0].telling, covers: [{ kind: "beat", index: 0 }], mark: { kind: "form", text: null }, foreshadow: [] },
      { telling: profile({ teller: lisle, person: 1, form: "testimony", reliability }), covers: [{ kind: "beat", index: 1 }, { kind: "reveal", key: "unbolted-door" }], mark: { kind: "heading", text: "Mr. Lisle" }, foreshadow: [] },
    ],
  });
  const misread = (over: Partial<NonNullable<StoryPlan["misreadings"]>[number]> = {}, reliability: "reliable" | "unreliable" = "unreliable"): StoryPlan => ({
    ...PLAN,
    tellings: [chapterTwo(reliability)],
    misreadings: [{ reveal: "unbolted-door", teller: "Mr. Edmund Lisle", how: "that a boy from the lane forced it", correctedIn: 3, ...over }],
  });

  it("passes a misreading to that section as a may item, corrects it in the chapter the plan names, and only where the reveal is found", () => {
    expect(checkPlan(misread())).toEqual([]);
    expect(validatePlan(misread(), SETTINGS)).toEqual([]);
    const found = briefFor(at(misread(), ["follow-ned"]));
    expect(found.sections![1].may).toHaveLength(1);
    expect(found.sections![1].may[0]).toContain("Mr. Edmund Lisle misreads what this shows");
    expect(found.sections![1].may[0]).toContain("that a boy from the lane forced it");
    expect(found.sections![0].may).toEqual([]);
    // Where the door is not found, the teller has nothing to get wrong, and the section lands only its beat.
    const missed = briefFor(at(misread(), ["ask-lisle"]));
    expect(missed.sections![1].may).toEqual([]);
    expect(missed.sections![1].covers).toEqual([1, 3]);
    // Chapter 3 corrects it, for the routes that found it, and says nothing of the answer.
    const corrected = briefFor(at(misread(), ["follow-ned", "accuse-hurd"]));
    expect(corrected.should.join(" ")).toContain("Mr. Edmund Lisle's earlier account of this");
    expect(corrected.should.join(" ")).toContain("was mistaken");
    expect(briefFor(at(misread(), ["ask-lisle", "accuse-hurd"])).should.join(" ")).not.toContain("mistaken");
    expect(leakTellingPrompt.system).toContain("A misreading is not a leak");
  });

  it("refuses a misreading by a reliable teller, one that is never corrected after it is told, and one whose words give the answer away", () => {
    expect(problemsOf(misread({}, "reliable")).join("\n")).toContain("but is a reliable teller");
    expect(problemsOf(misread({ correctedIn: 2 })).join("\n")).toContain("must be corrected in a later chapter");
    expect(problemsOf(misread({ reveal: "nothing" })).join("\n")).toContain("which the plan does not have");
    expect(problemsOf(misread({ teller: "Mr. Nobody" })).join("\n")).toContain("tells no chapter or section");
    expect(validatePlan(misread({ how: PLAN.threads[0].answer.text }), SETTINGS).join("\n")).toContain("repeats a fixed secret");
  });

  it("lets only a retrospective teller foreshadow, and only in the lines the plan gives", () => {
    expect(problemsOf(told())).toEqual([]);
    expect(briefFor(at(told())).sections![2].foreshadow).toEqual(["Nothing in the papers yet told what Saturday would bring."]);
    expect(briefFor(at(told())).sections![0].foreshadow).toEqual([]);
    expect(problemsOf(withSection(2, { telling: profile({ teller: { kind: "frame", name: null, howTheyKnow: "omniscient", source: null }, person: 1, form: "document" }) })).join("\n")).toContain("only a retrospective teller may foreshadow");
  });
});

describe("forms: stored marks, choice wording", () => {
  it("keeps a letter's date, salutation and signature, and a heading, as marks of the stored paragraphs", () => {
    const text = "@date 4 March 1887\n@salutation Dear Agnes,\nI write in haste.\n\nYours,\n@signature Mrs. Hudson\n\n@break\n\n@heading Dr. Watson\nThe woman came at nine.";
    const paragraphs = wholeParagraphs(text, true);
    expect(paragraphs).toEqual(["@date 4 March 1887", "@salutation Dear Agnes,", "I write in haste.", "Yours,", "@signature Mrs. Hudson", "@break", "@heading Dr. Watson", "The woman came at nine."]);
    expect(parseMark(paragraphs[0])).toEqual({ mark: "date", text: "4 March 1887" });
    expect(parseMark(paragraphs[2])).toBeNull();
    expect(markedParagraph("heading", "Dr. Watson")).toBe("@heading Dr. Watson");
    expect(sectionIndexes(paragraphs)).toEqual([0, 0, 0, 0, 0, 1, 1, 1]);
    expect(plainChapter(paragraphs)).toEqual({
      text: "4 March 1887\n\nDear Agnes,\n\nI write in haste.\n\nYours,\n\nMrs. Hudson\n\nThe woman came at nine.",
      sectionOf: [0, 0, 0, 0, 0, 1],
    });
  });

  it("never stores a mark line half written, and leaves chapters without marks exactly as they were", () => {
    expect(wholeParagraphs("One.\n\n@heading Dr. Wat", false)).toEqual(["One."]);
    expect(wholeParagraphs("One.\n\n@heading Dr. Watson\nTwo.", false)).toEqual(["One.", "@heading Dr. Watson"]);
    const prose = "He said \"no\".\n\nShe left.\n\n\n\nThe end.";
    expect(wholeParagraphs(prose, true)).toEqual(["He said \u201cno\u201d.", "She left.", "The end."]);
    expect(separateMarks("plain\n\ntext")).toBe("plain\n\ntext");
    const same = ["One.", "Two."];
    expect(plainChapter(same)).toEqual({ text: "One.\n\nTwo.", sectionOf: [0, 0] });
  });

  it("words the choices before a letter, a diary or a statement as what its writer does, and leaves prose choices as they were", () => {
    expect(choicesPromptFor("mystery").system).not.toContain("The chapter these choices lead to");
    expect(choicesPromptFor("mystery").version).toBe(7);
    const letter = choicesPromptFor("mystery", true, "letter");
    expect([letter.id, letter.version]).toEqual(["story.choices", 9]);
    expect(letter.system).toContain("is a letter, which the protagonist writes");
    expect(choicesPromptFor("mystery", true, "testimony").system).toContain("a statement taken down");
    // Each form is a text of its own and a version of its own: the mystery's are the numbered 7 and 9 to 13, another genre's derive from their text.
    const forms = ["letter", "diary", "case-notes", "testimony", "document"] as const;
    expect(forms.map((f) => choicesPromptFor("mystery", true, f).version)).toEqual([9, 10, 11, 12, 13]);
    const others = ["prose" as const, ...forms].map((f) => choicesPromptFor("romance", false, f).version);
    expect(others.every((v) => v >= DERIVED_FROM)).toBe(true);
    expect(new Set([7, 9, 10, 11, 12, 13, ...others]).size).toBe(12);
    expect(new Set(forms.map((f) => choicesPromptFor("mystery", true, f).system)).size).toBe(5);
    const plan: StoryPlan = { ...PLAN, tellings: [{ chapter: 2, telling: profile({ person: 1, form: "letter" }), sections: [], closed: [] }] };
    expect([1, 2, 3].map((n) => chapterForm(plan, n))).toEqual(["prose", "letter", "prose"]);
    expect(chapterForm(told(), 1)).toBe("diary");
    const state = at(plan, ["follow-ned"]);
    expect(briefFor(state).sections).toHaveLength(1);
    expect(briefFor(state).sections![0].mark).toEqual({ kind: "form", text: null });
  });
});

describe("accounts are claims, until narration or a second teller confirms them", () => {
  const ledger = (...bodies: StoryOperationBody[]) => replayStory(bodies.map((body, i): StoryOperation => ({ id: String(i), seq: i + 1, body, actor: "t" })));
  const start: StoryOperationBody = { kind: "story.start", plan: PLAN, settings: SETTINGS };
  const fact = (id: string, over: object = {}) => ({ id, subject: "Mr. Hurd", text: "Mr. Hurd left by the side door at nine.", kind: "event" as const, holder: null, cites: [], knownToProtagonist: true, importance: 2 as const, quote: "", ...over });

  it("records what a non-frame section states as that teller's claim, and what the frame or narration states as fact", () => {
    expect([THREE.sections[0], THREE.sections[1], THREE.sections[2]].map((s) => isAccount(s.telling))).toEqual([true, true, false]);
    expect(isAccount(profile({}))).toBe(false);
    expect(isAccount(profile({ reliability: "partial" }))).toBe(true);
    expect(isAccount(profile({ form: "letter" }))).toBe(true);

    const state = at(told());
    const brief = briefFor(state);
    const paragraphs = ["@date 3 March", "I wrote this at night.", "@heading Dr. Watson", "Q. What did you see?", "A. Mr. Hurd left by the side door at nine, as I stood on the stair.", "@break", "The papers go no further."];
    const read = toldIn(paragraphs, brief, hero);
    expect(read.told?.tellers).toEqual([hero, "Dr. Watson", null]);
    expect(read.told?.marked).toContain("[Section 2: told by Dr. Watson, an account]");
    expect(read.told?.marked).toContain("[Section 3: narration]");
    expect(read.text).not.toContain("@");
    expect(accountOf(read.text, "Mr. Hurd left by the side door at nine", read.told)).toBe("Dr. Watson");
    expect(accountOf(read.text, "The papers go no further", read.told)).toBeNull();
    // A chapter with no sections is its paragraphs joined, and has no accounts.
    expect(toldIn(["One.", "Two."], undefined, hero)).toEqual({ text: "One.\n\nTwo.", told: null });

    const chapter = read.text;
    const proposed = { quote: "Mr. Hurd left by the side door at nine", subject: "Mr. Josiah Hurd", text: "Mr. Hurd left by the side door.", kind: "event" as const, holder: null, cites: [], knownToProtagonist: true, importance: 2 };
    const names = [hero, ...PLAN.cast.map((c) => c.name)];
    const claim = acceptFact(proposed, "f1", new Set(), names, chapter, () => false, accountOf(chapter, proposed.quote, read.told));
    expect(claim).toMatchObject({ says: "Dr. Watson" });
    const plain = acceptFact(proposed, "f1", new Set(), names, chapter);
    expect(plain && "says" in plain).toBe(false);
    expect(factLine(claim!)).toBe("Dr. Watson says: Mr. Hurd left by the side door.");
  });

  it("attributes from the teller of the whole story where a chapter has no sections, and from nothing where it cannot be said", () => {
    // A chronicler the reader chose tells every chapter: the whole of it is his account, unmarked as it is.
    const whole = toldIn(["Mr. Hurd left by the side door at nine.", "She said nothing."], undefined, hero, { name: "Dr. Watson", source: hero });
    expect(whole.told).toMatchObject({ tellers: ["Dr. Watson"], sources: [[hero]], aligned: true, sectionOf: [0, 0] });
    expect(spanOf(whole.text, "Mr. Hurd left by the side door at nine", whole.told)).toEqual({ teller: "Dr. Watson", sources: [hero] });
    expect(accountOf(whole.text, "Mr. Hurd left by the side door at nine", whole.told)).toBe("Dr. Watson");
    expect(toldIn(["One.", "Two."], undefined, hero, null)).toEqual({ text: "One.\n\nTwo.", told: null });
    expect(wholeTeller(undefined, hero)).toBeNull();
    expect(wholeTeller({ tense: "past", teller: { kind: "protagonist", name: null }, author: { id: "world-voice", version: 1 } }, hero)).toBeNull();
    // A chronicler writes it up from what the protagonist told him; a third party saw it.
    expect(wholeTeller({ tense: "past", teller: { kind: "chronicler", name: "Dr. Watson" }, author: { id: "world-voice", version: 1 } }, hero)).toEqual({ name: "Dr. Watson", source: hero });
    expect(wholeTeller({ tense: "past", teller: { kind: "third-party", name: "Dr. Watson" }, author: { id: "world-voice", version: 1 } }, hero)).toEqual({ name: "Dr. Watson", source: null });

    const brief = briefFor(at(told()));
    // The same words in two sections are no one's: nothing is attributed to either.
    const twice = toldIn(["@date 3 March", "Mr. Hurd left by the side door at nine.", "@heading Dr. Watson", "Mr. Hurd left by the side door at nine, I saw it.", "@break", "@heading Papers", "The end."], brief, hero);
    expect(twice.told?.aligned).toBe(true);
    expect(accountOf(twice.text, "Mr. Hurd left by the side door at nine", twice.told)).toBeUndefined();
    expect(accountOf(twice.text, "I saw it", twice.told)).toBe("Dr. Watson");
    expect(accountOf(twice.text, "Never said", twice.told)).toBeUndefined();
    // A chapter that has not the sections its brief asked for is attributed to no one.
    const missing = toldIn(["@date 3 March", "A diary line.", "Mr. Hurd left by the side door at nine."], brief, hero);
    expect(missing.told?.aligned).toBe(false);
    expect(accountOf(missing.text, "Mr. Hurd left by the side door at nine", missing.told)).toBeUndefined();
  });

  it("rules out, by a cheap check, a confirmation that cannot stand: another named actor, a number or name the claim asserts that is missing; and never says yes", () => {
    const claim = { subject: "Mr. Josiah Hurd", holder: null, text: "Mr. Hurd left by the side door at nine." };
    const people = [hero, "Mr. Josiah Hurd", "Mr. Edmund Lisle", "Dr. Watson"];
    expect(cannotConfirm(claim, "Mr. Lisle left by the side door at nine.", people)).toBe("the words name Mr. Edmund Lisle, not Mr. Josiah Hurd");
    expect(cannotConfirm(claim, "Mr. Hurd left by the side door at ten.", people)).toContain("lack nine");
    // What it cannot tell it leaves to the recorder: a pronoun, a changed verb, a denial, an imagined or reported act, another's act.
    for (const words of ["He left by the side door at nine.", "Mr. Hurd went out by the side door at nine.", "Mr. Hurd did not leave by the side door at nine.", "Mr. Hurd imagined he left by the side door at nine.", "Mr. Hurd watched Mr. Lisle leave by the side door at nine."]) {
      expect(cannotConfirm(claim, words, people), words).toBeNull();
    }
    expect(cannotConfirm(claim, "Mr. Hurd left by the side door at nine, as the porter saw.", people)).toBeNull();
  });

  it("holds a verdict to what code can hold, whatever the model says: the claim open, the words verbatim and whole in one section, from narration or a teller who is no party to the claim", () => {
    const brief = briefFor(at(told()));
    const claimed = "Mr. Hurd left by the side door at nine";
    const ledger = { f1: { subject: "Mr. Josiah Hurd", holder: null, text: `${claimed}.`, says: "Dr. Watson", retiredIn: null } };
    const names = [hero, "Mr. Josiah Hurd", "Dr. Watson"];
    const judge = (paragraphs: string[], evidenceQuote: string, over: Partial<Parameters<typeof claimOutcomes>[0]> = {}, verdict: ClaimVerdict["verdict"] = "confirms", claimId = "f1") => {
      const read = toldIn(paragraphs, brief, hero);
      return claimOutcomes({ verdicts: [{ reasoning: "r", claimId, verdict, evidenceQuote }], ledger, shown: new Set(["f1"]), chapter: read.text, told: read.told, people: names, number: 3, ...over });
    };
    // Narration, in the frame's section: confirmed, and the whole sentence is kept as the evidence.
    const narration = ["@date 3 March", "A diary line.", "@heading Dr. Watson", "Q. Who?", "@break", "@heading Papers", `${claimed}, and the porter saw him go.`];
    const ok = judge(narration, claimed);
    expect(ok.refused).toEqual([]);
    expect(ok.confirms).toEqual([{ kind: "fact.confirm", chapter: 3, id: "f1", by: null, evidence: `${claimed}, and the porter saw him go.` }]);
    // A contradiction is recorded as one.
    expect(judge(narration, claimed, {}, "contradicts").disputes).toEqual([{ kind: "fact.dispute", chapter: 3, id: "f1", by: null, evidence: `${claimed}, and the porter saw him go.` }]);
    // An unrelated verdict changes nothing; one verdict a claim, the first.
    expect(judge(narration, claimed, {}, "unrelated")).toEqual({ confirms: [], disputes: [], refused: [] });
    const twice = claimOutcomes({ verdicts: [{ reasoning: "r", claimId: "f1", verdict: "contradicts", evidenceQuote: claimed }, { reasoning: "r", claimId: "f1", verdict: "confirms", evidenceQuote: claimed }], ledger, shown: new Set(["f1"]), chapter: toldIn(narration, brief, hero).text, told: toldIn(narration, brief, hero).told, people: names, number: 3 });
    expect([twice.confirms.length, twice.disputes.length]).toEqual([0, 1]);
    // Refused: words that are not the chapter's, however near; words short of a sentence's worth.
    expect(judge(narration, "Mr. Hurd went out by the side door at nine").refused[0].why).toBe("its words are not in the chapter");
    expect(judge(narration, "left by").refused[0].why).toBe("its words are not in the chapter");
    // Refused: the claimant's own section, one told by the claimant, a passage in two sections, and one over two paragraphs.
    const own = ["@date 3 March", "A diary line.", "@heading Dr. Watson", `${claimed}, I saw it.`, "@break", "@heading Papers", "The end."];
    expect(judge(own, claimed).refused[0].why).toContain("Dr. Watson's own");
    const heard = { sections: [brief.sections![0], { ...brief.sections![1], telling: profile({ teller: { kind: "third-party", name: "Mr. Farrant", howTheyKnow: "told-by", source: "Dr. Watson" }, person: 1, form: "testimony" }) }, brief.sections![2]] };
    const farrant = toldIn(["@date 3 March", "A diary line.", "@heading Mr. Farrant", `${claimed}, he tells me.`, "@break", "@heading Papers", "The end."], heard, hero);
    expect(claimOutcomes({ verdicts: [{ reasoning: "r", claimId: "f1", verdict: "confirms", evidenceQuote: claimed }], ledger, shown: new Set(["f1"]), chapter: farrant.text, told: farrant.told, people: names, number: 3 }).refused[0].why).toContain("told by Dr. Watson");
    const both = ["@date 3 March", `${claimed}, so the diary says.`, "@heading Mr. Farrant", `${claimed}, I saw it.`, "@break", "@heading Papers", "The end."];
    expect(judge(both, claimed).refused[0].why).toBe("its words are not whole in one section of one paragraph");
    expect(judge(["@date 3 March", "The sky was low, and Mr. Hurd", "left by the side door at nine.", "@heading Papers", "x"], "Mr. Hurd\n\nleft by the side door").refused[0].why).toBe("its words are not whole in one section of one paragraph");
    // Refused: a claim that is not in the ledger, was not shown, is not a claim (a fact) or is retired.
    expect(judge(narration, claimed, {}, "confirms", "f9").refused[0].why).toBe("it is not an open claim the recorder was shown");
    expect(judge(narration, claimed, { shown: new Set() }).refused).toHaveLength(1);
    expect(judge(narration, claimed, { ledger: { f1: { ...ledger.f1, says: null } } }).refused).toHaveLength(1);
    expect(judge(narration, claimed, { ledger: { f1: { ...ledger.f1, retiredIn: 2 } } }).refused).toHaveLength(1);
    // Refused, though the model said so: the words are about another person.
    const lisle = judge(["@date 3 March", "A diary line.", "@heading Dr. Watson", "Q. Who?", "@break", "@heading Papers", "Mr. Lisle left by the side door at nine."], "Mr. Lisle left by the side door at nine", { people: [...names, "Mr. Edmund Lisle"] });
    expect(lisle.confirms).toEqual([]);
    expect(lisle.refused[0].why).toContain("the words name Mr. Edmund Lisle");
    // A teller who is independent of the claimant does confirm: a second witness who is not the claimant's.
    const second = ["@date 3 March", "A diary line.", "@heading Dr. Watson", "Q. Who?", "@break", "@heading Mrs. Hudson", `${claimed}; I saw him go.`];
    const hudson = { sections: [brief.sections![0], brief.sections![1], { ...brief.sections![2], telling: profile({ teller: { kind: "third-party", name: "Mrs. Hudson", howTheyKnow: "witnessed", source: null }, person: 1, form: "testimony" }) }] };
    const seen = toldIn(second, hudson, hero);
    expect(claimOutcomes({ verdicts: [{ reasoning: "r", claimId: "f1", verdict: "confirms", evidenceQuote: claimed }], ledger, shown: new Set(["f1"]), chapter: seen.text, told: seen.told, people: names, number: 3 }).confirms[0]).toMatchObject({ by: "Mrs. Hudson" });
  });

  it("keeps whom a frame voice had it from: a chapter of frame narration that retells the claimant's account confirms nothing, plain frame narration does", () => {
    const brief = briefFor(at(told()));
    const claimed = "Mr. Hurd left by the side door at nine";
    const ledger = { f1: { subject: "Mr. Josiah Hurd", holder: null, text: `${claimed}.`, says: "Dr. Watson", retiredIn: null } };
    const names = [hero, "Mr. Josiah Hurd", "Dr. Watson"];
    const frame = (howTheyKnow: "told-by" | "omniscient", source: string | null): { sections: BriefSection[] } => ({
      sections: [{ ...brief.sections![2], telling: profile({ teller: { kind: "frame", name: null, howTheyKnow, source }, person: 1, form: "prose" }) }],
    });
    const paragraphs = [`${claimed}, and the porter saw him go.`];
    const judge = (read: ReturnType<typeof toldIn>) =>
      claimOutcomes({ verdicts: [{ reasoning: "r", claimId: "f1", verdict: "confirms", evidenceQuote: claimed }], ledger, shown: new Set(["f1"]), chapter: read.text, told: read.told, people: names, number: 3 });
    // A frame voice that had it from the claimant keeps who, though no one is named as its teller and all of it is narration.
    const retold = toldIn(paragraphs, frame("told-by", "Dr. Watson"), hero);
    expect(retold.told).toMatchObject({ tellers: [null], sources: [["Dr. Watson"]], aligned: true });
    expect(retold.told!.marked).toContain("narration, had from Dr. Watson");
    expect(spanOf(retold.text, claimed, retold.told)).toEqual({ teller: null, sources: ["Dr. Watson"] });
    expect(judge(retold).confirms).toEqual([]);
    expect(judge(retold).refused[0].why).toContain("told by Dr. Watson");
    // What a new fact from it is a claim of: the one who first said it, never the retelling voice; settled only on narration with no source.
    expect(claimantOf(retold.text, claimed, retold.told)).toBe("Dr. Watson");
    expect(claimantOf(retold.text, "never said at all", retold.told)).toBeUndefined();
    // Frame narration that had it from no one is plain narration, and confirms.
    const plain = toldIn(paragraphs, frame("omniscient", null), hero);
    expect(plain.told).toBeNull();
    expect(claimantOf(plain.text, claimed, plain.told)).toBeNull();
    expect(judge(plain).confirms).toHaveLength(1);
    // A frame voice that was told by someone else is an independent word on it.
    expect(judge(toldIn(paragraphs, frame("told-by", "Mrs. Hudson"), hero)).confirms).toHaveLength(1);
    // The same for the teller a reader chose for the whole story, who has it from the protagonist or from no one.
    expect(judge(toldIn(paragraphs, undefined, hero, { name: "Mr. Farrant", source: "Dr. Watson" })).confirms).toEqual([]);
    expect(judge(toldIn(paragraphs, undefined, hero, { name: "Mr. Farrant", source: null })).confirms[0]).toMatchObject({ by: "Mr. Farrant" });
  });

  it("keeps who wrote what a section reads: papers by the claimant, or by one who had it from the claimant, confirm nothing; a third party's letter does", () => {
    const brief = briefFor(at(told()));
    const claimed = "Mr. Hurd left by the side door at nine";
    const ledger = { f1: { subject: "Mr. Josiah Hurd", holder: null, text: `${claimed}.`, says: "Dr. Watson", retiredIn: null } };
    const names = [hero, "Mr. Josiah Hurd", "Dr. Watson"];
    const paper = (author: string | null, authorSource: string | null = null): PlanDocument => ({ key: "letter", title: "a letter", author, authorSource, holds: [{ chapter: 3, item: { kind: "beat", index: 0 } }], obtainedBy: { kind: "chapter", chapter: 1, key: null } });
    const reading = (document: PlanDocument) => {
      const section: BriefSection = { ...brief.sections![2], telling: profile({ teller: { kind: "frame", name: null, howTheyKnow: "read", source: "letter" }, person: 1, form: "document" }) };
      const read = toldIn([`${claimed}, and the porter saw him go.`], { sections: [section] }, hero, null, documentMakers({ cast: PLAN.cast, documents: [document] }, hero));
      return { read, outcome: claimOutcomes({ verdicts: [{ reasoning: "r", claimId: "f1", verdict: "confirms", evidenceQuote: claimed }], ledger, shown: new Set(["f1"]), chapter: read.text, told: read.told, people: names, number: 3 }) };
    };
    // Who the papers came from, by the names claims go by.
    expect(documentMakers({ cast: PLAN.cast, documents: [paper("watson", "farrant"), { ...paper("protagonist"), key: "diary" }, { ...paper(null), key: "notice" }] }, hero)).toEqual({ letter: ["Dr. Watson", "Mr. Farrant"], diary: [hero], notice: [] });
    // The claimant's own diary, read by a frame voice: its words are the claimant's, whoever sets them out.
    const diary = reading(paper("watson"));
    expect(diary.read.told).toMatchObject({ tellers: [null], sources: [["Dr. Watson"]], aligned: true });
    expect(diary.read.told!.marked).toContain("narration, had from Dr. Watson");
    expect(diary.outcome.confirms).toEqual([]);
    expect(diary.outcome.refused[0].why).toContain("told by Dr. Watson");
    // Papers by someone who had it from the claimant: the same.
    expect(reading(paper("farrant", "watson")).outcome.confirms).toEqual([]);
    // A third party's letter is another word on it, and so is a notice no one in the story wrote.
    expect(reading(paper("farrant")).outcome.confirms).toHaveLength(1);
    expect(reading(paper("farrant", "protagonist")).outcome.confirms).toHaveLength(1);
    expect(reading(paper(null)).read.told).toBeNull();
    expect(reading(paper(null)).outcome.confirms).toHaveLength(1);
    // Who wrote it is the plan's to say rightly: a cast key or the protagonist, never the same person twice, never a source with no author.
    const wrong = (d: PlanDocument) => problemsOf({ ...PLAN, documents: [d] }).join("\n");
    expect(wrong(paper("nobody"))).toContain('is written by "nobody", who is not in the cast');
    expect(wrong(paper("watson", "nobody"))).toContain('had from "nobody", who is not in the cast');
    expect(wrong(paper("watson", "watson"))).toContain("who had it from themselves");
    expect(wrong(paper(null, "watson"))).toContain("a source for its author but no author");
    expect(wrong(paper("watson", "protagonist"))).toBe("");
  });

  it("asks the recorder, in a version of its own, for a verdict on each claim, and shows it the cases that look like a confirmation and are not", () => {
    expect([recordClaimsPrompt.id, recordClaimsPrompt.version]).toEqual(["story.memory.record", 8]);
    const system = recordClaimsPrompt.system;
    // The verdict is typed, with the reasoning first.
    const schema = JSON.stringify(z.toJSONSchema(recordClaimsPrompt.schema));
    for (const word of ["verdicts", "claimId", "confirms", "contradicts", "unrelated", "evidenceQuote"]) expect(schema).toContain(word);
    expect(schema.indexOf("reasoning", schema.indexOf("verdicts"))).toBeLessThan(schema.indexOf("claimId"));
    // The borderline cases: embedded, imagined, watched, a different action, reported, a different actor, a denial, and the plain assertion.
    for (const case_ of ["Mara imagined she hid the ledger under the floorboards", "Mara watched Eli as he hid the ledger under the floorboards", "Mara found the ledger under the floorboards", "The cook said Mara hid the ledger under the floorboards", "Eli hid the ledger under the floorboards", "Mara did not hide the ledger under the floorboards", "Mara hid the ledger under the floorboards before the constable came"]) {
      expect(system, case_).toContain(case_);
    }
    expect(system).toContain("When in doubt, unrelated");
    expect(system).toContain("An unambiguous affirmative statement, and nothing less.");
    const rendered = recordClaimsPrompt.render({ hero, names: [hero], facts: [], chapter: "c", marked: "m" });
    expect(rendered).toContain("give a verdict on each claim it bears on");
  });

  it("recalls a claim as what someone says until it is confirmed, and then on the words that confirmed it", () => {
    const entry = { ...fact("f1", { says: "Dr. Watson", quote: "I saw Mr. Hurd go out by the side door at nine." }), chapter: 1 };
    expect(evidenceLine(entry)).toBe("Chapter 1: Dr. Watson says: “I saw Mr. Hurd go out by the side door at nine.” (a claim, not yet confirmed)");
    expect(evidenceLine({ ...entry, quote: "" })).toContain("Dr. Watson says:");
    const confirmed = { ...entry, says: null, confirmed: { chapter: 3, by: null, evidence: "Mr. Hurd left by the side door at nine.", claimedBy: "Dr. Watson" } };
    expect(evidenceLine(confirmed)).toBe("Chapter 3 said: “Mr. Hurd left by the side door at nine.” (noted as Mr. Hurd: Mr. Hurd left by the side door at nine.)");
    expect(evidenceLine(confirmed)).not.toContain("I saw");
    // A fact that was never a claim reads as it always did.
    expect(evidenceLine({ ...fact("f2", { quote: "A line." }), chapter: 2 })).toBe("Chapter 2 said: “A line.” (noted as Mr. Hurd: Mr. Hurd left by the side door at nine.)");
    // The record is in chapter order, a confirmed claim from the chapter that confirmed it.
    expect(inChapterOrder([{ chapter: 1, confirmed: { chapter: 4 } }, { chapter: 2 }, { chapter: 3 }]).map((f) => f.chapter)).toEqual([2, 3, 1]);
  });

  it("holds a claim in the ledger as a claim, confirms it by narration or a second teller, and not by its own teller", () => {
    const claimed = fact("f1", { says: "Dr. Watson" });
    const rival = fact("f2", { says: "Mr. Farrant", text: "Mr. Hurd left by the side door at ten." });
    const state = ledger(start, { kind: "fact.record", chapter: 1, facts: [claimed, rival] });
    // Two witnesses telling one event differently is two claims, not a contradiction of the ledger.
    expect(state.facts.f1.says).toBe("Dr. Watson");
    expect(state.facts.f2.says).toBe("Mr. Farrant");
    const confirm = (by: string | null, id = "f1"): StoryOperationBody => ({ kind: "fact.confirm", chapter: 1, id, by, evidence: "Mr. Hurd went out by the side door at nine." });
    const op = (body: StoryOperationBody, s: StoryState): StoryOperation => ({ id: "x", seq: s.seq + 1, body, actor: "t" });
    expect(() => applyStory(state, op(confirm("Dr. Watson"), state))).toThrow(StoryOperationRejected);
    expect(() => applyStory(state, op(confirm(null, "missing"), state))).toThrow(/is not a claim/);
    expect(applyStory(state, op(confirm(null), state)).facts.f1.says).toBeNull();
    expect(applyStory(state, op(confirm("Mr. Farrant"), state)).facts.f1.says).toBeNull();
    const confirmed = applyStory(state, op(confirm(null), state));
    // What confirmed it, when and by whom stays with the fact, and so does who first claimed it.
    expect(confirmed.facts.f1.confirmed).toEqual({ chapter: 1, by: null, evidence: "Mr. Hurd went out by the side door at nine.", claimedBy: "Dr. Watson" });
    expect(applyStory(state, op(confirm("Mr. Farrant"), state)).facts.f1.confirmed?.by).toBe("Mr. Farrant");
    expect(() => applyStory(state, op({ ...confirm(null), evidence: "" } as StoryOperationBody, state))).toThrow(StoryOperationRejected);
    expect(() => applyStory(confirmed, op(confirm(null), confirmed))).toThrow(/is not a claim/);
    expect(confirmed.facts.f2.says).toBe("Mr. Farrant");
    // A fact with no teller is not a claim, and cannot be confirmed.
    const plainLedger = ledger(start, { kind: "fact.record", chapter: 1, facts: [fact("f1")] });
    expect(() => applyStory(plainLedger, op(confirm(null), plainLedger))).toThrow(StoryOperationRejected);
  });

  it("filters what a section's teller could know of the record by how they know it", () => {
    const state = ledger(start, {
      kind: "fact.record",
      chapter: 1,
      facts: [
        fact("f1", { subject: "Dr. Watson", text: "Dr. Watson stood on the stair at nine.", importance: 2 }),
        fact("f2", { subject: "Mr. Josiah Hurd", text: "Mr. Hurd whispered in the study." }),
        fact("f3", { subject: "Hester Dunn", text: "Hester keeps the draft.", importance: 3 }),
      ],
    });
    const cast = { kind: "third-party" as const, name: "Dr. Watson", howTheyKnow: "witnessed" as const, source: null };
    expect(knownTo(state, cast, hero).map((f) => f.id)).toEqual(["f1"]);
    expect(knownTo(state, { ...cast, kind: "protagonist", name: null }, hero).map((f) => f.id).sort()).toEqual(["f1", "f2", "f3"]);
    expect(knownTo(state, { ...cast, howTheyKnow: "told-by", source: hero }, hero).map((f) => f.id).sort()).toEqual(["f1", "f2", "f3"]);
    expect(knownTo(state, { kind: "frame", name: null, howTheyKnow: "omniscient", source: null }, hero)).toHaveLength(3);
  });
});

describe("the reader's narration settings reach the plan and the writer", () => {
  const asked = { tense: "present" as const, teller: { kind: "chronicler" as const, name: "Dr. Watson" }, author: "gothic" };

  it("offers the teller kinds the plan allows, and refuses what it does not", () => {
    const options = tellerOptions(PLAN);
    expect(options[0]).toEqual({ kind: "protagonist", name: null });
    expect(options.filter((o) => o.kind === "chronicler").map((o) => o.name)).toEqual(["Sherlock Holmes", "Dr. Watson", "Dr. Grimesby Roylott", "Mr. Farrant"]);
    expect(options.some((o) => o.name === "Mr. Josiah Hurd" || o.name === "Mr. Edmund Lisle")).toBe(false);
    expect(options.some((o) => o.kind === "third-party")).toBe(false);
    // Narration the reader left as the plan has it is recorded as none: such a story is written as every story before the telling profile.
    expect(narrationToBegin(PLAN, undefined)).toEqual({ person: "third" });
    expect(narrationToBegin(PLAN, { tense: "past", teller: { kind: "protagonist", name: null }, author: "world-voice" })).toEqual({ person: "third" });
    expect(narrationToBegin(PLAN, { person: "second" })).toEqual({ person: "second" });
    expect(narrationToBegin(PLAN, asked)).toMatchObject({ person: "third", narration: { tense: "present", teller: { kind: "chronicler", name: "Dr. Watson" }, author: { id: "gothic", version: 1 } } });
    expect(narrationToBegin(PLAN, { ...asked, teller: { kind: "chronicler", name: "Mr. Josiah Hurd" } })).toBeNull();
    expect(narrationToBegin(PLAN, { ...asked, teller: { kind: "third-party", name: "Dr. Watson" } })).toBeNull();
    expect(narrationToBegin(PLAN, { author: "nobody" })).toBeNull();
    // A teller who is not the protagonist tells in the first person: the person asked for is not theirs to choose.
    expect(narrationToBegin(PLAN, { person: "second", teller: asked.teller })?.person).toBe("third");
    const everywhere = { ...PLAN, acts: PLAN.acts.map((a) => ({ ...a, present: [...a.present.filter((k) => k !== "watson"), "watson"] })) };
    expect(tellerOptions(everywhere).some((o) => o.kind === "third-party" && o.name === "Dr. Watson")).toBe(true);
    expect(Terms.parse({ narration: asked }).narration).toEqual(asked);
    expect(Terms.safeParse({ narration: { tense: "future" } }).success).toBe(false);
  });

  it("carries them into Settings, the writer's voice sheet and the tense, and puts a third party on stage", () => {
    const begun = { person: "third" as const, narration: narrationToBegin(PLAN, asked)!.narration! };
    const settings: Settings = { ...SETTINGS, person: begun.person, narration: begun.narration };
    const state = at(PLAN, [], settings);
    const ctx = chapterContext(state, briefFor(state), world, [], "so far", false);
    expect(ctx.voice.narration.tense).toBe("present");
    expect(ctx.voice.telling!.narration).toContain("present tense");
    expect(ctx.voice.telling!.narration).toContain('"I" is Dr. Watson');
    expect(ctx.voice.telling!.narration).toContain("writing it up after the fact");
    expect(ctx.voice.telling!.narration).toContain("told them");
    expect(ctx.voice.telling!.author.join("\n")).toContain("Author: Gothic");
    expect(ctx.voice.cadence?.[0]).toContain("550");
    const prompt = writerPrompt(ctx);
    expect(prompt.version).toBe(90);
    expect(prompt.prompt).toContain("Narration: first person");
    expect(prompt.prompt).toContain("Author: Gothic");
    // A third party the reader chose is in every scene, though chapter 2's act does not bring them on; a chronicler, who was told, is not.
    const partied = at(PLAN, ["ask-lisle"], { ...settings, narration: { ...begun.narration, teller: { kind: "third-party", name: "Dr. Watson" } } });
    expect(briefFor(partied).present).toContain("Dr. Watson");
    expect(briefFor(at(PLAN, ["ask-lisle"], settings)).present).not.toContain("Dr. Watson");
    // A story begun without settings keeps the version 11 prompt, whatever the plan.
    expect(writerPrompt(chapterContext(at(PLAN), briefFor(at(PLAN)), world, [], "so far", false)).version).toBe(90);
  });

  it("is chosen on the edition page from what the plan allows, and sends only what the reader changed", () => {
    const choices = narrationChoices(tellerOptions(PLAN), [{ id: "world-voice", label: "x" }, { id: "gothic", label: "Gothic" }]);
    expect(narrationTerms({ person: "third", tense: "past", teller: "protagonist", author: "world-voice" }, choices)).toBeUndefined();
    const watson = choices.tellers.find((t) => t.name === "Dr. Watson")!;
    expect(tellerValue(watson)).toBe("chronicler:Dr. Watson");
    expect(tellerLabel(watson)).toBe("Dr. Watson, writing it up afterwards");
    expect(narrationTerms({ person: "second", tense: "present", teller: tellerValue(watson), author: "gothic" }, choices)).toEqual({ person: "second", tense: "present", teller: watson, author: "gothic" });
    expect(narrationTerms({ person: "third", tense: "past", teller: "chronicler:Nobody", author: "nobody" }, choices)).toBeUndefined();
  });
});

describe("the grader and the bench read sections as the plan does", () => {
  it("holds a section boundary to be a switch by design, and counts only prose as words", () => {
    expect(gradeSectionsPrompt("strict").system).toContain("is never head-hopping");
    expect(gradeSectionsPrompt("strict").version).toBe(3);
    expect(gradePrompt("strict").version).toBe(2);
    const brief = briefFor(at(told()));
    const input = { brief, text: "t", focus: hero };
    expect(gradeSectionsPrompt("lenient").render(input)).toContain("2. told by Dr. Watson (testimony, witnessed), landing must items 2, 3");
    const marked = ["@date 3 March", "word ".repeat(40).trim(), "@heading Dr. Watson", "Q. Who?", "@break", "The end."];
    const plain = ["word ".repeat(40).trim(), "Q. Who?", "The end."];
    const grade = (paragraphs: string[]) => codeGrade({ ...brief, sections: undefined, wordRange: undefined, targetWords: 42 }, paragraphs, PLAN, true);
    expect(grade(marked)).toEqual(grade(plain));
  });

  it("finds what a written chapter lacks of its brief's sections: a heading, a form's marks, words", () => {
    const brief = briefFor(at(told()));
    const words = (n: number) => "word ".repeat(n).trim();
    const good = ["@date 3 March", words(310), "@heading Dr. Watson", "Q. Who?", words(310), "@break", "@heading The papers", words(320)];
    expect(sectionProblems(good, brief)).toEqual([]);
    expect(sectionProblems(["@date 3 March", words(310), words(300)], brief)).toEqual(["the chapter has 1 section; the brief has 3"]);
    const bare = ["words", "@heading Dr. Wat", words(310), "@break", "@heading The papers", "short"];
    expect(sectionProblems(bare, brief)).toEqual([
      "section 1 is a diary and has no date",
      "section 1 has 1 words; the least is 300",
      'section 2 should open with the heading "Dr. Watson"',
      "section 3 has 1 words; the least is 300",
    ]);
    expect(sectionProblems(["Plain."], { sections: undefined })).toEqual([]);
  });

  it("has bench scenarios for the three-section chapter, each author pack and the narration combinations, none of them run here", () => {
    expect(TELLING_SCENARIOS.map((s) => s.id)).toEqual(["three-sections", "two-witnesses", "author-gothic", "author-hardboiled", "author-comic", "author-chronicler", "chronicler-watson", "second-present"]);
    for (const scenario of TELLING_SCENARIOS) {
      const brief = Brief.parse(briefOf(scenario));
      expect(briefSectionProblems(brief, mystery), scenario.id).toEqual([]);
      const context = withTelling({ voice: { profile: "p", genreNotes: [], tone: "tense", narration: { person: "third", tense: "past", focus: hero } }, characters: [], places: [], voicePassages: [], storySoFar: "", brief }, scenario);
      const prompt = writerPrompt(context);
      expect(prompt.version, scenario.id).toBe(90);
      expect(context.voice.telling?.sections?.length, scenario.id).toBe(scenario.sections?.length);
      if (scenario.id.startsWith("author-")) expect(context.voice.telling!.author.join("\n")).toContain(`Author: ${scenario.id.slice(7)[0].toUpperCase()}${scenario.id.slice(8)}`);
    }
    const three = TELLING_SCENARIOS[0];
    expect(three.sections!.map((s) => s.telling.form)).toEqual(["diary", "testimony", "document"]);
    expect(three.sections!.map((s) => s.telling.narrator.teller.kind)).toEqual(["protagonist", "third-party", "frame"]);
    expect(TELLING_SCENARIOS.find((s) => s.id === "second-present")!.person).toBe("second");
  });
});
