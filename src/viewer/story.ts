// The author's story page: what happens grouped as the book is read or as it happens, and an event's correction.
import { z } from "zod";
import type { OperationBody } from "@/src/world/operations";
import { OperationRejected, type WorldState } from "@/src/world/reducer";
import { storyOrder, type EventRow } from "./facts";

/** Events under one heading: a part of the book, or (column null) the time before the book begins. */
export interface StoryGroup {
  column: number | null;
  events: EventRow[];
}

function push(groups: StoryGroup[], column: number | null, e: EventRow) {
  const last = groups[groups.length - 1];
  if (last && last.column === column) last.events.push(e);
  else groups.push({ column, events: [e] });
}

/**
 * Events as they happen, under the part of the book where each happens. A memory or letter placed after an event sits
 * with that event; one placed before the book begins sits under null; one not yet placed stays under the part that tells it.
 */
export function storyGroups(events: EventRow[]): StoryGroup[] {
  const known = new Set(events.map((e) => e.id));
  const groups: StoryGroup[] = [];
  for (const e of storyOrder(events)) {
    const placed = e.told === "recalled" && e.placed && (e.after === null || known.has(e.after));
    // A placed event comes straight after the event it follows (or its other followers), so it shares that group.
    push(groups, placed ? (e.after === null ? null : (groups[groups.length - 1]?.column ?? null)) : e.column, e);
  }
  return groups;
}

/** Events in the order the book tells them, under the part that tells each. */
export function bookGroups(events: EventRow[]): StoryGroup[] {
  const groups: StoryGroup[] = [];
  for (const e of events) push(groups, e.column, e);
  return groups;
}

/** How many events the book tells after they happened, and how many of those nobody has placed yet. */
export function memoryCounts(events: EventRow[]) {
  const recalled = events.filter((e) => e.told === "recalled");
  return { placed: recalled.filter((e) => e.placed).length, unplaced: recalled.filter((e) => !e.placed).length };
}

/** The "when" a form sends for a told-later event nobody has placed; "" is before the book begins, anything else an event's id. */
export const UNPLACED = "unplaced";

/**
 * A person's correction to an event: what it says, and for one told after the fact, where it happens in the story.
 * It is an ordinary event revision, so the edit history can undo it.
 */
export function eventCorrection(state: WorldState, eventId: string, summary: string, when: string | null): OperationBody {
  const event = state.events[eventId];
  if (!event) throw new OperationRejected("No such event.");
  const body = { kind: "event.revise" as const, eventId, ...event, summary };
  if (event.told !== "recalled" || when === null) return body;
  if (when === UNPLACED) return { ...body, after: null, placed: false };
  return { ...body, after: when ? z.uuid().parse(when) : null, placed: true };
}
