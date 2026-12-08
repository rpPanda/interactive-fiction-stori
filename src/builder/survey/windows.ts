// Cuts a work into survey windows at division boundaries. Pure.

export interface WindowDivision {
  id: string;
  parentId: string | null;
  level: number;
  position: number;
  address: string;
  label: string;
}

export interface WindowBlock {
  divisionId: string | null;
  position: number;
  kind: string;
  text: string;
}

export interface SurveyWindow {
  index: number;
  /** Addresses of the divisions the window covers: entities found here are scoped to them. */
  divisionAddresses: string[];
  labels: string[];
  text: string;
  estimatedTokens: number;
}

export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

interface Unit {
  address: string;
  label: string;
  text: string;
}

export function buildWindows(divisions: WindowDivision[], blocks: WindowBlock[], budgetTokens: number): SurveyWindow[] {
  const children = new Map<string | null, WindowDivision[]>();
  for (const d of [...divisions].sort((a, b) => a.position - b.position)) {
    children.set(d.parentId, [...(children.get(d.parentId) ?? []), d]);
  }
  const ownBlocks = new Map<string, WindowBlock[]>();
  for (const b of [...blocks].sort((a, b) => a.position - b.position)) {
    if (!b.divisionId || (b.kind !== "paragraph" && b.kind !== "heading")) continue;
    ownBlocks.set(b.divisionId, [...(ownBlocks.get(b.divisionId) ?? []), b]);
  }
  const textOf = (d: WindowDivision): string =>
    [...(ownBlocks.get(d.id) ?? []).map((b) => b.text), ...(children.get(d.id) ?? []).map(textOf)].join("\n\n");

  // A division over budget is split at its children, or else at paragraph boundaries.
  const units = (d: WindowDivision): Unit[] => {
    const text = textOf(d);
    if (estimateTokens(text) <= budgetTokens) return [{ address: d.address, label: d.label, text }];
    const kids = children.get(d.id) ?? [];
    if (kids.length) {
      const own = (ownBlocks.get(d.id) ?? []).map((b) => b.text).join("\n\n");
      return [...(own ? [{ address: d.address, label: d.label, text: own }] : []), ...kids.flatMap(units)];
    }
    const parts: Unit[] = [];
    let current: string[] = [];
    for (const b of ownBlocks.get(d.id) ?? []) {
      if (current.length && estimateTokens([...current, b.text].join("\n\n")) > budgetTokens) {
        parts.push({ address: d.address, label: `${d.label} (part ${parts.length + 1})`, text: current.join("\n\n") });
        current = [];
      }
      current.push(b.text);
    }
    if (current.length) {
      parts.push({ address: d.address, label: parts.length ? `${d.label} (part ${parts.length + 1})` : d.label, text: current.join("\n\n") });
    }
    return parts;
  };

  const allUnits = (children.get(null) ?? []).flatMap(units);
  const windows: SurveyWindow[] = [];
  let pending: Unit[] = [];
  const flush = () => {
    if (!pending.length) return;
    const text = pending.map((u) => u.text).join("\n\n");
    windows.push({
      index: windows.length,
      divisionAddresses: [...new Set(pending.map((u) => u.address))],
      labels: pending.map((u) => u.label),
      text,
      estimatedTokens: estimateTokens(text),
    });
    pending = [];
  };
  for (const unit of allUnits) {
    const combined = [...pending, unit].map((u) => u.text).join("\n\n");
    if (pending.length && estimateTokens(combined) > budgetTokens) flush();
    pending.push(unit);
  }
  flush();
  return windows;
}
