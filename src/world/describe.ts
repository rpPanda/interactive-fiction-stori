// Operations in words, for History, Proposals and the line an edit leaves behind.
import { CORE_LINKS, type Axis, type OperationBody, type Standing, type STANDINGS } from "./operations";
import type { PROFILE_FIELDS, VOICE_ASPECTS } from "./operations";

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

export const VOICE_LABEL: Record<(typeof VOICE_ASPECTS)[number], string> = {
  pointOfView: "Point of view",
  tense: "Tense",
  rhythm: "Rhythm",
  diction: "Diction",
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
    case "batch":
      return body.label;
    case "undo":
      return `Undid operation ${body.seq}`;
    case "version.publish":
      return `Published version ${body.label}`;
  }
}

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** A refusal from the reducer in the builder's words: entity IDs become names, "entity" its name alone. */
export function inWords(reason: string, names: Record<string, string>): string {
  const text = reason.replace(/entity ([0-9a-f-]{36})/g, (m, id: string) => names[id] ?? m).replace(UUID_IN_TEXT, (id) => names[id] ?? "an entity");
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? "" : ".");
}
