// Prints the source ceilings the D5 replay reads: node_modules/.bin/tsx docs/ar/D5-print-costs.ts
import { COST, LIMITS } from "@/src/story/service";
import { latestPacks } from "@/src/packs";
import { LENGTH_CHAPTERS } from "@/src/story/terms";
import { OFFER_MAX } from "@/src/story/state";

console.log(JSON.stringify({ COST, LIMITS, genres: latestPacks("genre").map((p) => p.id), LENGTH_CHAPTERS, OFFER_MAX }, null, 2));
