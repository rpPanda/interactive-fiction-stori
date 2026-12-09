// FROZEN: casting.ts MYSTERY_ROLES as they were before the roles moved into packs/genre/mystery@1.
export const MYSTERY_ROLES: { role: string; romantic: boolean; spareLeads?: boolean; weights: Record<string, number> }[] = [
  { role: "culprit", romantic: false, spareLeads: true, weights: { darkTensions: 2, hasSecret: 2, wants: 1, distrustedBy: 1, dislikedBy: 1, disdainedBy: 1 } },
  { role: "false-suspect", romantic: false, spareLeads: true, weights: { distrustedBy: 1.5, tensions: 1.5, dislikedBy: 1, wants: 1 } },
  { role: "ally", romantic: false, weights: { trustedBy: 2, respectedBy: 1.5, fondOf: 1, prominence: 2 } },
  { role: "pressure", romantic: false, spareLeads: true, weights: { fearedBy: 2, dangerTensions: 2, distrustsOthers: 1.5 } },
  { role: "witness", romantic: false, weights: { bonds: 0.5, midProminence: 2 } },
];
