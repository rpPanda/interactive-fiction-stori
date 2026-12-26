// Read the canonical plan files beside this script, even from another worktree.
import { readFileSync } from "node:fs";

function read(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8").replace(/^```[^]*?^```/gm, "");
}

function rows(name) {
  return read(name).split(/\r?\n/)
    .filter(line => /^\| [A-Z]\d+ \|/.test(line))
    .map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
}

const errors = [];
const tasks = new Map();
const board = new Map();
const blackboard = read("blackboard.md");
const claims = new Set([...blackboard.matchAll(/^\| ([WB]\d+) \|/gm)].map(match => match[1]));
const events = new Map();
for (const [, event, id] of blackboard.matchAll(/^### (E\d+) · ([A-Z]\d+) ·/gm)) {
  if (events.has(event)) errors.push(`Duplicate event ${event}`);
  events.set(event, id);
}

function add(id, phase, needs, gate) {
  if (tasks.has(id)) errors.push(`Duplicate work order ${id}`);
  tasks.set(id, { phase, gate, needs: needs === "—" ? [] : needs.split(",").map(s => s.trim()) });
}
for (const [id, phase, needs] of rows("cards.md")) add(id, phase, needs, false);
for (const [id, needs] of rows("verification.md")) add(id, id.slice(1), needs, true);

for (const [id, title, state, owner, ref, proof] of rows("progress.md")) {
  if (board.has(id)) errors.push(`Duplicate progress row ${id}`);
  if (!tasks.has(id)) errors.push(`Unknown progress row ${id}`);
  board.set(id, { title, state, owner, ref, proof });
}

const finished = id => board.get(id)?.state === (tasks.get(id)?.gate ? "Passed" : "Accepted");
const waiting = id => tasks.get(id).needs.filter(dep => !finished(dep));
const cards = [...tasks.keys()].filter(id => !tasks.get(id).gate);
const gates = [...tasks.keys()].filter(id => tasks.get(id).gate);
if (!cards.length || !gates.length) errors.push("Missing work orders or gates");

const visited = new Set();
function checkPath(id, path = []) {
  if (path.includes(id)) return errors.push(`Cycle: ${[...path, id].join(" → ")}`);
  if (!tasks.has(id)) return errors.push(`Unknown prerequisite ${id} for ${path.at(-1)}`);
  if (visited.has(id)) return;
  visited.add(id);
  for (const dep of tasks.get(id).needs) checkPath(dep, [...path, id]);
}

for (const [id, { gate, phase, needs }] of tasks) {
  checkPath(id);
  if (gate) {
    const expected = cards.filter(card => tasks.get(card).phase === phase);
    if (expected.length !== needs.length || expected.some(card => !needs.includes(card))) {
      errors.push(`${id}: required cards differ from phase ${phase}`);
    }
  } else if (!gates.includes(`G${phase}`)) errors.push(`${id}: missing gate G${phase}`);

  const item = board.get(id);
  if (!item) {
    errors.push(`Missing progress row ${id}`);
    continue;
  }
  const { state, owner, ref, proof } = item;
  const states = gate ? ["Pending", "Review", "Blocked", "Failed", "Passed"]
    : ["Queued", "Active", "Review", "Blocked", "Rework", "Accepted"];
  if (!states.includes(state)) errors.push(`${id}: invalid state ${state}`);
  if (state === states[0]) continue;
  if (!owner || owner === "—") errors.push(`${id}: assign an owner`);
  const refs = ref?.split(/[, ]+/) ?? [];
  if (state === "Blocked" && !refs.some(r => r.startsWith("B") && claims.has(r))) {
    errors.push(`${id}: missing blackboard blocker`);
  }
  if (!gate && state !== "Blocked" && !refs.some(r => r.startsWith("W") && claims.has(r))) {
    errors.push(`${id}: missing work claim`);
  }
  if (["Active", "Review", "Accepted", "Passed"].includes(state) && waiting(id).length) {
    errors.push(`${id}: unmet prerequisites ${waiting(id).join(", ")}`);
  }
  if (state !== "Active" && state !== "Blocked" && events.get(proof) !== id) {
    errors.push(`${id}: missing matching evidence event`);
  }
}

if (errors.length) {
  console.error("Resolve board inconsistencies before dispatch:\n" + errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`${cards.filter(finished).length}/${cards.length} cards accepted · ${gates.filter(finished).length}/${gates.length} gates passed`);
  for (const gate of gates) {
    const { needs } = tasks.get(gate);
    console.log(`${gate} ${board.get(gate).state} · ${needs.filter(finished).length}/${needs.length} · ${board.get(gate).title}`);
  }
  const groups = new Map();
  for (const [id, { gate }] of tasks) {
    const { state, title, owner, ref } = board.get(id);
    if (finished(id)) continue;
    const deps = waiting(id);
    let label = state;
    if (state === "Queued" || state === "Pending") {
      if (deps.length && gate) continue;
      label = deps.length ? "Waiting" : gate ? "Gate candidates" : "Ready";
    }
    if (!groups.has(label)) groups.set(label, []);
    const detail = label === "Waiting" ? `${id} ← ${deps.join(",")}` : `${id} ${title}`;
    groups.get(label).push(owner === "—" ? detail : `${detail} (${owner}, ${ref})`);
  }
  for (const [label, items] of groups) console.log(`\n${label} (${items.length}): ${items.join(" · ")}`);
}
