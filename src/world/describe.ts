// Operations in words, for History, Proposals and the line an edit leaves behind.
import { CORE_LINKS, RATING_LABEL, type Axis, type OperationBody, type Standing, type STANDINGS } from "./operations";
import type { PROFILE_FIELDS, VOICE_KEYS } from "./operations";

export const AXIS_LABEL: Record<Axis, string> = { trust: "Trust", affection: "Affection", respect: "Respect", fear: "Fear" };

type Word = (typeof STANDINGS)[Axis][number];

/** Each standing as it reads before the other character's name: "Ann is fond of Ben". */
export const STANDING_LABEL: Record<Word, string> = {
  distrusts: "distrusts",
  doubts: "doubts",
  unsure: "is unsure of",
  trusts: "trusts",
  confides: "confides in",
  hates: "hates",
  dislikes: "dislikes",
  indifferent: "is indifferent to",
  fond: "is fond of",
  loves: "loves",
  despises: "despises",
  disdains: "looks down on",
  accepts: "accepts",
  respects: "respects",
  admires: "admires",
  unafraid: "is not afraid of",
  uneasy: "is uneasy with",
  afraid: "is afraid of",
  terrified: "is terrified of",
};

/** A link's words, core or declared by the world: "lives at". */
export const linkLabel = (link: string, declared: Record<string, { label: string }> = {}) => (Object.hasOwn(CORE_LINKS, link) ? CORE_LINKS[link].label : undefined) ?? (Object.hasOwn(declared, link) ? declared[link].label : undefined) ?? link.replace(/_/g, " ");

export const standingWords = (standings: Standing[]) => standings.map((s) => STANDING_LABEL[s.word]).join(", ");

export const PROFILE_LABEL: Record<(typeof PROFILE_FIELDS)[number], string> = {
  summary: "The world in brief",
  period: "Period",
  setting: "Setting",
  socialOrder: "Social order",
  howItWorks: "How the world works",
  genre: "Native genre",
  rating: "Content rating",
};

export const SHEET_LABEL: Record<string, string> = {
  summary: "Who they are",
  age: "Age",
  status: "Status",
  traits: "Traits",
  wants: "Wants",
  fears: "Fears",
  secrets: "Secrets",
  speech: "How they speak",
  standings: "Where they stand with others",
  feel: "How it feels",
  contents: "What is there",
  connections: "What it lies in and leads to",
};

export const VOICE_LABEL: Record<(typeof VOICE_KEYS)[number], string> = {
  pointOfView: "Point of view",
  tense: "Tense",
  rhythm: "Rhythm",
  diction: "Diction",
  anchor: "Prose anchor",
};

const quote = (s: string) => `\u201c${s}\u201d`;
const opening = (s: string, max = 70) => quote(s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}\u2026` : s);

/**
 * One line naming what the operation does. `names` maps entity IDs to names as they were before it applied;
 * `devices` and `interactions` name those by ID ("Ann → Ben").
 */
export function describeOperation(
  body: OperationBody,
  names: Record<string, string>,
  devices: Record<string, string> = {},
  interactions: Record<string, string> = {},
): string {
  const name = (id: string) => names[id] ?? "an entity";
  switch (body.kind) {
    case "entity.add":
      return `Added the ${body.entityKind} ${body.name}`;
    case "entity.alias.add":
      return `Added the name ${quote(body.alias)} to ${name(body.entityId)}`;
    case "entity.alias.remove":
      return `Removed the name ${quote(body.alias)} from ${name(body.entityId)}`;
    case "entity.rename":
      return `Renamed ${name(body.entityId)} to ${body.name}`;
    case "entity.describe":
      return `Rewrote the description of ${name(body.entityId)}`;
    case "entity.merge":
      return `Merged ${name(body.fromId)} into ${name(body.intoId)}`;
    case "entity.split": {
      const moved = [body.name, ...body.aliases.filter((a) => a !== body.name)];
      return `Split ${body.name} off from ${name(body.fromId)}, with ${moved.length === 1 ? "that name" : moved.map(quote).join(", ")}`;
    }
    case "entity.retire":
      return `Retired ${name(body.entityId)}: ${body.reason}`;
    case "entity.restore":
      return `Restored ${name(body.entityId)}`;
    case "entity.check":
      return `Checked the page of ${name(body.entityId)}`;
    case "world.profile.set":
      return `Set ${PROFILE_LABEL[body.field].toLowerCase()}: ${opening(body.text)}`;
    case "world.voice.set":
      return `Set the voice\u2019s ${VOICE_LABEL[body.aspect].toLowerCase()}: ${opening(body.text)}`;
    case "world.device.set":
      return devices[body.deviceId] ? `Rewrote the device ${body.name}` : `Added the device ${body.name}`;
    case "world.device.remove":
      return `Removed the device ${devices[body.deviceId] ?? ""}`.trim();
    case "relationship.interact":
      return `Recorded ${name(body.fromId)} \u2192 ${name(body.towardId)}: ${standingWords(body.standings)}`;
    case "relationship.revise":
      return `Revised ${name(body.fromId)} \u2192 ${name(body.towardId)}: ${standingWords(body.standings)}`;
    case "relationship.remove":
      return `Removed an interaction${interactions[body.interactionId] ? ` (${interactions[body.interactionId]})` : ""}`;
    case "vocab.declare":
      return `Declared ${body.links.length === 1 ? "the link" : "the links"} ${body.links.map((l) => quote(l.label)).join(", ")}`;
    case "fact.state":
      return `Stated ${name(body.subjectId)} ${linkLabel(body.link)} ${name(body.objectId)}`;
    case "fact.revise":
      return `Revised ${name(body.subjectId)} ${linkLabel(body.link)} ${name(body.objectId)}${body.status === "disputed" ? " (disputed)" : body.until ? " (ended)" : ""}`;
    case "fact.remove":
      return "Removed a fact";
    case "event.add":
      return `Added the event ${opening(body.summary)}`;
    case "event.revise":
      return `Revised the event ${opening(body.summary)}`;
    case "event.remove":
      return "Removed an event";
    case "knowledge.record":
    case "knowledge.revise":
      return `${body.kind === "knowledge.record" ? "Recorded" : "Revised"}: ${name(body.whoId)} ${body.act} ${opening(body.what, 50)}`;
    case "knowledge.remove":
      return "Removed a piece of knowledge";
    case "world.rule.set":
      return `Set the rule ${opening(body.text)}`;
    case "world.rule.remove":
      return "Removed a rule";
    case "look.set":
      return `Chose the look ${quote(body.look.name)}`;
    case "kit.set":
      return `Set the kit ${quote(body.kit.name)}`;
    case "kit.lock":
      return body.lock === "fixed" ? `Fixed ${quote(body.path)} in the kit` : `Opened ${quote(body.path)} in the kit to the director`;
    case "kit.brief.set":
      return body.brief ? `Described the feel of the pages: ${opening(body.brief.text || "dials only")}` : "Took back the description of the feel of the pages";
    case "world.names.set": {
      const given = body.given.masculine.length + body.given.feminine.length + body.given.unmarked.length;
      return `Set the name lists: ${given} given names and ${body.surnames.length} surnames`;
    }
    case "world.rating.set":
      return `Rated the world ${quote(RATING_LABEL[body.rating])}`;
    case "world.ready":
      return "Marked the world ready for a story";
    case "world.unready":
      return "Took the world off the shelf: no new story begins in it until it is marked ready again";
    case "world.discovery.set":
      return body.listed ? "Let search engines list the world's sample stories" : "Took the world's sample stories off what search engines list";
    case "world.rename":
      return `Renamed the world from ${body.from} to ${body.to}`;
    case "world.rename.undo":
      return "Undid the world rename";
    case "world.controls.set":
      return "Set the world's defaults and limits";
    case "title.desk.set":
      return body.desk?.status === "unlisted" ? "Took a title off the shelf" : body.desk?.status === "approved" ? "Approved a title" : body.desk?.copy ? "Changed the back-cover words of a title" : body.desk?.tags ? "Changed the tags and notices of a title" : "Cleared what was decided of a title";
    case "entity.persona":
      return body.wearerId ? `Made ${name(body.personaId)} a persona worn by ${name(body.wearerId)}` : `${name(body.personaId)} is no longer a persona`;
    case "batch":
      return body.label;
    case "sheet.set":
      return body.text ? `Set the ${SHEET_LABEL[body.field]?.toLowerCase() ?? body.field} on the sheet of ${name(body.entityId)}` : `Cleared the ${SHEET_LABEL[body.field]?.toLowerCase() ?? body.field} on the sheet of ${name(body.entityId)}`;
    case "seat.set":
      return `Set the entry seat ${quote(body.role)}`;
    case "seat.remove":
      return "Removed an entry seat";
    case "tension.set":
      return `Set the tension ${opening(body.stake, 50)}`;
    case "tension.remove":
      return "Removed a tension";
    // What a record says is told only once the author approved it: History is read by anyone where editing is off, and a proposal or a hidden record is not theirs to read.
    case "situation.add":
      return "Proposed a recurring scene";
    case "situation.revise":
      return body.status === "approved" ? `Approved the recurring scene ${quote(body.name)}` : body.status === "hidden" ? "Hid a recurring scene" : "Revised a recurring scene";
    case "situation.remove":
      return "Removed a recurring scene";
    case "seed.add":
      return "Proposed a story seed";
    case "seed.revise":
      return body.status === "approved" ? `Approved the story seed ${opening(body.premise, 50)}` : body.status === "hidden" ? "Hid a story seed" : "Revised a story seed";
    case "seed.remove":
      return "Removed a story seed";
    case "standing.set":
      return body.status === "approved" ? `Approved where ${name(body.fromId)} stands toward ${name(body.towardId)}: ${standingWords(body.standings)}` : body.status === "hidden" ? "Hid a judged standing" : "Judged a standing";
    case "standing.remove":
      return "Removed a judged standing";
    case "event.depend":
      return body.on.length ? `Set what an event depends on (${body.on.length})` : "Cleared what an event depends on";
    case "world.invariant.set":
      return `${body.confirmed ? "Confirmed" : "Proposed"} the invariant ${opening(body.text, 50)}`;
    case "world.invariant.remove":
      return "Removed an invariant";
    case "undo":
      return `Undid operation ${body.seq}`;
    case "version.publish":
      return body.of ? `Went back to an earlier version: ${body.label}` : `Published version ${body.label}`;
  }
}

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** A refusal from the reducer in the builder's words: entity IDs become names, "entity" its name alone. */
export function inWords(reason: string, names: Record<string, string>): string {
  const text = reason.replace(/entity ([0-9a-f-]{36})/g, (m, id: string) => names[id] ?? m).replace(UUID_IN_TEXT, (id) => names[id] ?? "an entity");
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? "" : ".");
}
