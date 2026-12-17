// What a look pack holds (plan/book-engine/g-art-and-vibe.md, G2): a kit, with its night variant and its locks, that must
// pass the current save floor before it can be built into the registry. The pack's SKILL.md says what the look is for. Mood variants
// (G5) will sit beside the kit.
import { z } from "zod";
import { checkKitForSave, KitSchema } from "@/lib/kit";

export const LookPack = z
  .strictObject({
    kind: z.literal("look"),
    id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase id, such as fog-proof"),
    version: z.number().int().min(1),
    label: z.string().trim().min(1).max(80),
    kit: KitSchema,
  })
  .superRefine((p, ctx) => {
    for (const { field, message } of checkKitForSave(p.kit).problems) ctx.addIssue({ code: "custom", path: ["kit", ...(field ? field.split(".") : [])], message });
  });
export type LookPack = z.infer<typeof LookPack>;
