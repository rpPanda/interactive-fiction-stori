// AR-D5 replay: simulated write-ahead policies for shelf openings and later branches.
// Reads the source ceilings as JSON on stdin (from docs/ar/D5-print-costs.ts). Deterministic: fixed seeds; no model, network or spend.
import { readFileSync } from "node:fs";

const SRC = JSON.parse(readFileSync(0, "utf8"));
const P = SRC.COST.preparedFirst;
const WRITE = SRC.COST.write;
const AHEAD = SRC.COST.ahead;
const K = SRC.LENGTH_CHAPTERS.short.target;
const OPTIONS = SRC.OFFER_MAX;
const CAP = SRC.LIMITS.dailyUsd;
const N = SRC.genres.length;
const DAY = 1440;

const A = { days: 30, perDay: 6, completion: 0.5, readMin: 10, writerMin: 4, openMin: 10, seeds: 20, seed0: 1000 };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function routes(seed, perDay, completion) {
  const rnd = rng(seed);
  const q = completion ** (1 / (K - 1));
  const out = [];
  let t = 0;
  for (;;) {
    t += (-Math.log(1 - rnd()) * DAY) / perDay;
    if (t >= A.days * DAY) return out;
    let reached = 1;
    while (reached < K && rnd() < q) reached++;
    out.push({ t, slot: Math.floor(rnd() * N), reached });
  }
}

function run(seed, cfg) {
  const rs = routes(seed, cfg.perDay, cfg.completion);
  const holds = [];
  const hold = (a, b, usd) => holds.push([a, b, usd]);
  const stock = Array(N).fill(null);
  const starts = Array.from({ length: N }, () => []);
  const opening = { written: 0, used: 0 };
  const ahead = { written: 0, used: 0 };
  const startWaits = [];
  const laterWaits = [];
  const recent = (s, t) => starts[s].filter((x) => t - x <= 7 * DAY).length;
  const write = (s, t) => {
    if (stock[s] || (cfg.gate && recent(s, t) < cfg.gate)) return;
    stock[s] = { readyAt: t + cfg.openMin };
    hold(t, t + cfg.openMin, P);
    opening.written++;
  };
  if (cfg.prefill) for (let s = 0; s < N; s++) write(s, 0);
  for (const r of rs) {
    const { t, slot: s } = r;
    starts[s].push(t);
    let wait;
    if (stock[s]) {
      wait = Math.max(0, stock[s].readyAt - t);
      stock[s] = null;
      opening.used++;
    } else {
      wait = cfg.writerMin;
      hold(t, t + wait, WRITE);
    }
    if (cfg.refill) write(s, t);
    startWaits.push(wait);
    let at = t + wait;
    for (let k = 1; k <= r.reached && k < K; k++) {
      if (cfg.ahead) {
        for (let j = 0; j < OPTIONS; j++) hold(at, at + cfg.writerMin, AHEAD);
        ahead.written += OPTIONS;
      }
      if (k === r.reached) break;
      const chosenAt = at + cfg.readMin;
      let w;
      if (cfg.ahead) {
        w = Math.max(0, cfg.writerMin - cfg.readMin);
        ahead.used++;
      } else {
        w = cfg.writerMin;
        hold(chosenAt, chosenAt + w, WRITE);
      }
      laterWaits.push(w);
      at = chosenAt + w;
    }
  }
  const events = [];
  for (const [a, b, usd] of holds) events.push([a, usd], [b, -usd]);
  events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let held = 0;
  let peak = 0;
  for (const [, d] of events) {
    held += d;
    peak = Math.max(peak, held);
  }
  const sorted = [...startWaits].sort((x, y) => x - y);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    starts: rs.length,
    zeroWait: startWaits.filter((w) => w === 0).length / rs.length,
    meanStart: mean(startWaits),
    p95Start: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] ?? 0,
    laterChapters: laterWaits.length,
    meanLater: mean(laterWaits),
    openWritten: opening.written,
    openUsed: opening.used,
    openUnused: opening.written - opening.used,
    aheadWritten: ahead.written,
    aheadUnused: ahead.written - ahead.used,
    peakUsd: peak,
  };
}

const POLICIES = [
  { name: "current", prefill: true, refill: true },
  { name: "briefs-only" },
  { name: "chosen-only", refill: true },
  { name: "selective", refill: true, gate: 2 },
  { name: "branches-ahead (counterfactual)", prefill: true, refill: true, ahead: true },
];
const BASE = { perDay: A.perDay, completion: A.completion, readMin: A.readMin, writerMin: A.writerMin, openMin: A.openMin };

function summarize(cfg) {
  const rows = Array.from({ length: A.seeds }, (_, i) => run(A.seed0 + i, cfg));
  const mean = (k) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  const min = (k) => Math.min(...rows.map((r) => r[k]));
  const max = (k) => Math.max(...rows.map((r) => r[k]));
  return { mean, min, max };
}

const f = (x, d = 1) => x.toFixed(d);
const pct = (x) => `${Math.round(100 * x)}%`;
const usd = (x) => `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}`;

console.log(`AR-D5 replay. Means over ${A.seeds} seeds (${A.seed0}-${A.seed0 + A.seeds - 1}). [sim] simulated; [ceiling] sum of reservation ceilings, not spend; [derived] arithmetic on other values.`);
console.log(`[source] preparedFirst $${P.toFixed(4)} | write $${WRITE.toFixed(4)} | ahead $${AHEAD.toFixed(4)} | short story ${K} chapters | ${OPTIONS} options per choice | ${N} genre slots | site daily cap ${usd(CAP)}`);
console.log(`[assumed, not measured] ${A.days} days | ${A.perDay} starts/day over slots | completion ${A.completion} | reading ${A.readMin} min/chapter | writer ${A.writerMin} min per live or later chapter | ${A.openMin} min per prepared opening`);
console.log("");
console.log("A. Starts, waits and work");
console.log("policy | starts [sim] | zero-wait starts [sim] | opening wait mean, min [sim] | opening wait p95, min [sim, mean of per-seed p95] | later chapters [sim] | later wait mean, min [sim] | openings written [sim] | openings used [sim] | openings unused at day 30 [sim] | ahead chapter writes [sim] | ahead writes unused [sim]");
for (const pol of POLICIES) {
  const s = summarize({ ...BASE, ...pol });
  console.log([pol.name, f(s.mean("starts"), 0), pct(s.mean("zeroWait")), f(s.mean("meanStart")), f(s.mean("p95Start")), f(s.mean("laterChapters"), 0), f(s.mean("meanLater")), f(s.mean("openWritten")), f(s.mean("openUsed")), f(s.mean("openUnused")), f(s.mean("aheadWritten"), 0), f(s.mean("aheadUnused"), 0)].join(" | "));
}
console.log("");
console.log("B. Reservation ceilings per run, $ (not spend)");
console.log("policy | peak held ceiling, mean [sim, ceiling] | peak range, min-max [sim, ceiling] | $5 site daily cap minus mean peak [derived, ignores settled spend]");
for (const pol of POLICIES) {
  const s = summarize({ ...BASE, ...pol });
  console.log([pol.name, usd(s.mean("peakUsd")), `${usd(s.min("peakUsd"))} to ${usd(s.max("peakUsd"))}`, usd(CAP - s.mean("peakUsd"))].join(" | "));
}
console.log("");
console.log("C. Sensitivity, per-run means");
console.log("setting [assumed] | policy | opening wait mean, min [sim] | later wait mean, min [sim] | openings unused [sim] | ahead writes unused [sim] | peak held ceiling mean [sim, ceiling]");
const SETTINGS = [
  ["reading 5 min/chapter", { readMin: 5 }],
  ["reading 20 min/chapter", { readMin: 20 }],
  ["completion 0.3", { completion: 0.3 }],
  ["completion 0.8", { completion: 0.8 }],
  ["writer 2 min", { writerMin: 2 }],
  ["writer 8 min", { writerMin: 8 }],
  ["demand 0.2 starts/day", { perDay: 0.2 }],
];
for (const [label, over] of SETTINGS) {
  for (const pol of POLICIES.filter((p) => ["current", "briefs-only", "selective", "branches-ahead (counterfactual)"].includes(p.name))) {
    const s = summarize({ ...BASE, ...over, ...pol });
    console.log([label, pol.name, f(s.mean("meanStart")), f(s.mean("meanLater")), f(s.mean("openUnused")), f(s.mean("aheadUnused"), 0), usd(s.mean("peakUsd"))].join(" | "));
  }
}
