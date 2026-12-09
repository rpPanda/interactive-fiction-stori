// The programmatic grading of a golden case: each check reads one place in the output and compares it, so the same output
// always grades the same way. The judge is for what these cannot say.
import type { Check } from "./golden";

export interface CheckResult {
  id: string;
  pass: boolean;
  /** What was found, shortened, when the check failed. */
  found?: string;
}

/** The values a path selects: `$` is the output, `.` steps into a key or an index, `*` takes every element. */
export function select(output: unknown, path: string): unknown[] {
  let values: unknown[] = [output];
  for (const step of path === "$" ? [] : path.split(".")) {
    if (step === "*") {
      values = values.flatMap((v) => (Array.isArray(v) ? v : []));
    } else {
      values = values.flatMap((v) => (v !== null && typeof v === "object" && Object.hasOwn(v, step) ? [(v as Record<string, unknown>)[step]] : []));
    }
  }
  return values;
}

const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v) ?? "");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const short = (v: unknown) => text(v).slice(0, 160);

function holds(check: Check, v: unknown): boolean {
  const fold = (s: string) => (check.ci ? s.toLowerCase() : s);
  const value = check.value;
  switch (check.op) {
    case "equals":
      return same(v, value);
    case "notEquals":
      return !same(v, value);
    case "contains":
      return fold(text(v)).includes(fold(text(value)));
    case "notContains":
      return !fold(text(v)).includes(fold(text(value)));
    case "includes":
      return Array.isArray(v) && v.some((x) => same(x, value));
    case "notIncludes":
      return Array.isArray(v) && !v.some((x) => same(x, value));
    case "matches":
      return new RegExp(String(value), check.flags).test(text(v));
    case "notMatches":
      return !new RegExp(String(value), check.flags).test(text(v));
    case "lte":
      return typeof v === "number" && v <= Number(value);
    case "gte":
      return typeof v === "number" && v >= Number(value);
    case "lengthLte":
      return (typeof v === "string" || Array.isArray(v)) && v.length <= Number(value);
    case "lengthGte":
      return (typeof v === "string" || Array.isArray(v)) && v.length >= Number(value);
    case "exists":
    case "notExists":
      return true;
  }
}

/** Grades the output against every check. A check on a path the output lacks fails, except `notExists`, `notContains`, `notIncludes` and `notMatches` where nothing is there to find. */
export function runChecks(output: unknown, checks: Check[]): CheckResult[] {
  return checks.map((check) => {
    const values = select(output, check.path);
    if (check.op === "exists") return values.length ? { id: check.id, pass: true } : { id: check.id, pass: false, found: "nothing at that path" };
    if (check.op === "notExists") return values.length ? { id: check.id, pass: false, found: short(values[0]) } : { id: check.id, pass: true };
    const negative = check.op === "notContains" || check.op === "notIncludes" || check.op === "notMatches" || check.op === "notEquals";
    if (!values.length) return negative ? { id: check.id, pass: true } : { id: check.id, pass: false, found: "nothing at that path" };
    // With `*` the path selects every element, and each must hold.
    const failing = values.findIndex((v) => !holds(check, v));
    return failing < 0 ? { id: check.id, pass: true } : { id: check.id, pass: false, found: short(values[failing]) };
  });
}
