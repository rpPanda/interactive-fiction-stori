// Operations in words, for History, Proposals and the line an edit leaves behind.
import type { OperationBody } from "./operations";
import type { PROFILE_FIELDS, VOICE_ASPECTS } from "./operations";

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

/** One line naming what the operation does. `names` maps entity IDs to names as they were before it applied. */
export function describeOperation(body: OperationBody, names: Record<string, string>, devices: Record<string, string> = {}): string {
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
