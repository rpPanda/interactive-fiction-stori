// AR-D5 replay: write-ahead policies on a shelf of reusable titles (one free title per slot, POOL_TARGET 1).
// Reads source values as JSON on stdin (from docs/ar/D5-print-costs.ts). Deterministic: fixed seeds; no model, network or spend.
import { readFileSync } from "node:fs";

const SRC = JSON.parse(readFileSync(0, "utf8"));
if (SRC.POOL_TARGET !== 1) throw new Error("the replay models one free title per slot (POOL_TARGET 1)");
const PLAN = SRC.planReserve;
const PREP = SRC.COST.preparedFirst;
const WRITE = SRC.COST.write;
const AHEAD = SRC.COST.ahead;
const K = SRC.LENGTH_CHAPTERS.short.target;
const OPTIONS = SRC.OFFER_MAX;
const CAP = SRC.LIMITS.dailyUsd;
const N = SRC.genres.length;
const DAY = 1440;

const BASE = { days: 30, perDay: 6, completion: 0.5, variantShare: 0.25, readMin: 10, writerMin: 4, planMin: 2, prepMin: 10, publishDays: [15] };
const SEEDS = 20;
const SEED0 = 1000;

// ready / publish: which titles are prepared when planned ("all", "none", "demand"); after: after a start ("none", "any", "demand").
const POLICIES = [
  { name: "current", ready: "all", publish: "all", after: "none" },
  { name: "briefs-only", ready: "none", publish: "none", after: "none" },
  { name: "chosen-only", ready: "none", publish: "none", after: "any" },
  { name: "selective", ready: "demand", publish: "demand", after: "demand" },
  { name: "branches-ahead (counterfactual)", ready: "all", publish: "all", after: "none", ahead: true },
];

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

function routes(seed, cfg) {
  const rnd = rng(seed);
  const q = cfg.completion ** (1 / (K - 1));
  const out = [];
  let t = 0;
  for (;;) {
    t += (-Math.log(1 - rnd()) * DAY) / cfg.perDay;
    if (t >= cfg.days * DAY) return out;
    let reached = 1;
    while (reached < K && rnd() < q) reached++;
    const slot = Math.floor(rnd() * N);
    out.push({ t, slot, variant: rnd() < cfg.variantShare, reached });
  }
}

function run(seed, cfg, pol) {
  const rs = routes(seed, cfg);
  const stagger = cfg.planMin + cfg.prepMin;
  const holds = [];
  const hold = (a, b, usd) => holds.push([a, b, usd]);
  const alive = Array(N).fill(null);
  const titles = [];
  const starts = Array.from({ length: N }, () => []);
  const ceil = { plan: 0, prepared: 0, live: 0, later: 0, ahead: 0 };
  const n = { copies: 0, live: 0, later: 0, aheadWritten: 0, aheadUsed: 0 };
  const startWaits = [];
  const laterWaits = [];
  const recent = (s, t) => starts[s].filter((x) => t - x <= 7 * DAY).length;
  const wanted = (mode, s, t) => mode === "all" || mode === "any" || (mode === "demand" && recent(s, t) >= 2);
  const prepare = (title, t) => {
    title.prepared = true;
    title.readyAt = t + cfg.prepMin;
    hold(t, t + cfg.prepMin, PREP);
    ceil.prepared += PREP;
  };
  // A slot's title is planned, then (when the policy says so) its opening is written: refillPool does these in turn per slot.
  const plan = (s, t, mode) => {
    const title = { prepared: false, copies: 0, readyAt: Infinity };
    titles.push(title);
    alive[s] = title;
    hold(t, t + cfg.planMin, PLAN);
    ceil.plan += PLAN;
    if (wanted(mode, s, t)) prepare(title, t + cfg.planMin);
  };
  const pubs = cfg.publishDays.map((d) => d * DAY);
  for (let s = 0; s < N; s++) plan(s, s * stagger, pol.ready);
  let pi = 0;
  for (const r of rs) {
    while (pi < pubs.length && pubs[pi] <= r.t) {
      for (let s = 0; s < N; s++) plan(s, pubs[pi] + s * stagger, pol.publish);
      pi++;
    }
    const { t, slot: s, variant, reached } = r;
    starts[s].push(t);
    const title = alive[s];
    let wait;
    // A reader on the title's own terms copies its prepared opening; the shelf title stays free for the next reader.
    if (!variant && title.prepared && title.readyAt <= t) {
      wait = 0;
      n.copies++;
      title.copies++;
    } else {
      wait = cfg.writerMin;
      n.live++;
      hold(t, t + wait, WRITE);
      ceil.live += WRITE;
    }
    // The begun job writes the reader's chapter first, then refills: an opening after a start is written once that chapter is done.
    if (!title.prepared && wanted(pol.after, s, t)) prepare(title, t + wait);
    startWaits.push(wait);
    let at = t + wait;
    for (let k = 1; k <= reached && k < K; k++) {
      if (pol.ahead) {
        for (let j = 0; j < OPTIONS; j++) hold(at, at + cfg.writerMin, AHEAD);
        ceil.ahead += OPTIONS * AHEAD;
        n.aheadWritten += OPTIONS;
      }
      if (k === reached) break;
      const chosenAt = at + cfg.readMin;
      let w;
      if (pol.ahead) {
        w = Math.max(0, cfg.writerMin - cfg.readMin);
        n.aheadUsed++;
      } else {
        w = cfg.writerMin;
        hold(chosenAt, chosenAt + w, WRITE);
        ceil.later += WRITE;
      }
      n.later++;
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
  const prepared = titles.filter((x) => x.prepared);
  const usedTitles = prepared.filter((x) => x.copies > 0).length;
  const sorted = [...startWaits].sort((x, y) => x - y);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const total = ceil.plan + ceil.prepared + ceil.live + ceil.later + ceil.ahead;
  return {
    starts: rs.length,
    copies: n.copies,
    liveFirst: n.live,
    zeroWait: n.copies / rs.length,
    meanStart: mean(startWaits),
    p95Start: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] ?? 0,
    later: n.later,
    meanLater: mean(laterWaits),
    titles: titles.length,
    prepared: prepared.length,
    usedTitles,
    unusedPrepared: prepared.length - usedTitles,
    copiesPerPrepared: prepared.length ? n.copies / prepared.length : 0,
    aheadWritten: n.aheadWritten,
    aheadUnused: n.aheadWritten - n.aheadUsed,
    ceilPlan: ceil.plan,
    ceilPrepared: ceil.prepared,
    ceilLive: ceil.live,
    ceilLater: ceil.later,
    ceilAhead: ceil.ahead,
    ceilTotal: total,
    ceilUnused: (prepared.length - usedTitles) * PREP + (n.aheadWritten - n.aheadUsed) * AHEAD,
    peakUsd: peak,
  };
}

function summarize(cfg, pol) {
  const rows = Array.from({ length: SEEDS }, (_, i) => run(SEED0 + i, cfg, pol));
  const mean = (k) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  const min = (k) => Math.min(...rows.map((r) => r[k]));
  const max = (k) => Math.max(...rows.map((r) => r[k]));
  return { mean, min, max };
}

const f = (x, d = 1) => x.toFixed(d);
const pct = (x) => `${Math.round(100 * x)}%`;
const usd = (x) => `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}`;
const usd4 = (x) => `$${x.toFixed(4)}`;

console.log(`AR-D5 replay. Means over ${SEEDS} seeds (${SEED0}-${SEED0 + SEEDS - 1}). [sim] simulated; [ceiling] sum of reservation ceilings, not spend; [derived] arithmetic on other values.`);
console.log(`[source] plan reserve ${usd4(PLAN)} | prepared chapter ${usd4(PREP)} | live chapter ${usd4(WRITE)} | ahead option ${usd4(AHEAD)} | short story ${K} chapters | ${OPTIONS} options per choice | ${N} genre slots, ${SRC.POOL_TARGET} free title each | site daily cap ${usd(CAP)}`);
console.log(`[assumed, not measured] ${BASE.days} days | ${BASE.perDay} starts/day over slots | completion ${BASE.completion} | terms-variant share ${BASE.variantShare} | reading ${BASE.readMin} min/chapter | writer ${BASE.writerMin} min per live or later chapter | plan ${BASE.planMin} min, then prepared opening ${BASE.prepMin} min | publication with content change on day ${BASE.publishDays.join(", ")}`);
console.log("");
console.log("A. Starts, waits and titles, per run");
console.log("policy | starts [sim] | copies of prepared chapter [sim] | live first chapters [sim] | zero-wait starts [sim] | opening wait mean, min [sim] | opening wait p95, min [sim, mean of per-seed p95] | later chapters [sim] | later wait mean, min [sim] | titles planned [sim] | prepared titles [sim] | prepared titles with copies [sim] | prepared titles with 0 copies [sim] | copies per prepared title [derived] | ahead writes [sim] | ahead writes unused [sim]");
for (const pol of POLICIES) {
  const s = summarize(BASE, pol);
  console.log([pol.name, f(s.mean("starts"), 0), f(s.mean("copies"), 0), f(s.mean("liveFirst"), 0), pct(s.mean("zeroWait")), f(s.mean("meanStart")), f(s.mean("p95Start")), f(s.mean("later"), 0), f(s.mean("meanLater")), f(s.mean("titles")), f(s.mean("prepared")), f(s.mean("usedTitles")), f(s.mean("unusedPrepared")), f(s.mean("copiesPerPrepared")), f(s.mean("aheadWritten"), 0), f(s.mean("aheadUnused"), 0)].join(" | "));
}
console.log("");
console.log("B. Ceilings per run, $ [ceiling]");
console.log("policy | plan reserves [ceiling] | prepared openings [ceiling] | live first chapters [ceiling] | later chapters [ceiling] | ahead options [ceiling] | total [ceiling] | total per start [derived] | unused prepared openings and ahead options [derived from sim counts]");
for (const pol of POLICIES) {
  const s = summarize(BASE, pol);
  console.log([pol.name, usd(s.mean("ceilPlan")), usd(s.mean("ceilPrepared")), usd(s.mean("ceilLive")), usd(s.mean("ceilLater")), usd(s.mean("ceilAhead")), usd(s.mean("ceilTotal")), usd(s.mean("ceilTotal") / s.mean("starts")), usd(s.mean("ceilUnused"))].join(" | "));
}
console.log("");
console.log("C. Peak held ceiling per run [sim, ceiling]");
console.log("policy | peak held ceiling mean | peak range min-max | site daily cap minus mean peak [derived, ignores settled spend]");
for (const pol of POLICIES) {
  const s = summarize(BASE, pol);
  console.log([pol.name, usd(s.mean("peakUsd")), `${usd(s.min("peakUsd"))} to ${usd(s.max("peakUsd"))}`, usd(CAP - s.mean("peakUsd"))].join(" | "));
}
console.log("");
console.log("D. Sensitivity, per-run means");
console.log("setting [assumed] | policy | copies [sim] | live first chapters [sim] | opening wait mean, min [sim] | later wait mean, min [sim] | prepared titles with 0 copies [sim] | total ceiling per run [ceiling] | peak held ceiling mean [ceiling]");
const SETTINGS = [
  ["reading 5 min/chapter", { readMin: 5 }],
  ["reading 20 min/chapter", { readMin: 20 }],
  ["completion 0.3", { completion: 0.3 }],
  ["completion 0.8", { completion: 0.8 }],
  ["variant share 0%", { variantShare: 0 }],
  ["variant share 50%", { variantShare: 0.5 }],
  ["publication every 7 days", { publishDays: [7, 14, 21, 28] }],
  ["demand 0.2 starts/day", { perDay: 0.2 }],
];
for (const [label, over] of SETTINGS) {
  for (const pol of POLICIES) {
    const s = summarize({ ...BASE, ...over }, pol);
    console.log([label, pol.name, f(s.mean("copies"), 0), f(s.mean("liveFirst"), 0), f(s.mean("meanStart")), f(s.mean("meanLater")), f(s.mean("unusedPrepared")), usd(s.mean("ceilTotal")), usd(s.mean("peakUsd"))].join(" | "));
  }
}
