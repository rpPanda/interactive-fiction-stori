// A look or kit as the new variables the reading page can read (plan/reading-ui-upgrade.md, "Kit variables on the page"):
// CSS custom properties for the ranges, the motion and the night inks, data attributes for every closed list. A look with
// no kit wears the defaults, which are today's page. Every value comes from a closed list or a bounded range, so none can
// carry style or markup. Pure; lib/look.ts's lookStyle adds the properties to today's, and the page reads the attributes.

import type { CSSProperties } from "react";
import type { Kit } from "./kit";
import { DEFAULT_GROUPS, motionMs, REDUCED_FADE_MS, REDUCED_SETTLE_MS, type Groups } from "./kit-vocab";
import type { Look } from "./look";

const isKit = (look: Look | Kit): look is Kit => "kit" in look;

/** The kit's groups, or the defaults for a look with none. */
export const groupsOf = (look: Look | Kit): Groups => (isKit(look) ? look : DEFAULT_GROUPS);

/** The kit's ranges, motion and night inks as CSS custom properties, beside the ones lookStyle sets for today's look. */
export function kitStyle(look: Look | Kit): CSSProperties {
  const { paper, openings, motion } = groupsOf(look);
  const ms = motionMs(motion);
  const style: Record<string, string> = {
    "--vignette": String(paper.vignette),
    "--margin-scale": String(paper.margin),
    "--initial-lines": String(openings.initialLines),
    // The whole arrival, a new passage's arrival, and the column's rise when a book opens, at the kit's tempo.
    "--arrive-ms": `${ms.arrival}ms`,
    "--reveal-ms": `${ms.reveal}ms`,
    "--rise-ms": `${ms.rise}ms`,
    // What each of them becomes under reduced motion.
    "--reduced-ms": `${REDUCED_FADE_MS}ms`,
    "--settle-reduced-ms": `${REDUCED_SETTLE_MS}ms`,
  };
  if (isKit(look) && look.night) {
    const { colors, blend } = look.night;
    style["--night-ground"] = colors.ground;
    style["--night-leaf"] = colors.leaf;
    style["--night-ink"] = colors.ink;
    style["--night-ink-2"] = colors.ink2;
    style["--night-rule"] = colors.ink;
    style["--night-hair"] = colors.hair;
    style["--night-plate-blend"] = blend;
  }
  return style as CSSProperties;
}

/**
 * The kit's closed lists as data attributes for the page's root, one per variable. Where a kit's variable only adds to
 * one of today's (the choice mark, the chapter close), the attribute holds the one that applies: the look's own when
 * the kit leaves it at "base".
 */
export function kitData(look: Look | Kit): Record<`data-${string}`, string> {
  const g = groupsOf(look);
  return {
    "data-texture": g.paper.texture,
    "data-vignette": g.paper.vignette > 0 ? "on" : "off",
    "data-justify": g.type.justify,
    "data-paragraph": g.type.paragraph,
    "data-first-line": g.type.firstLine,
    "data-heading-case": g.type.headingCase,
    "data-heading-align": g.type.headingAlign,
    "data-figures": g.type.figures,
    "data-number": g.openings.number,
    "data-initial": g.openings.initial,
    "data-epigraph": g.openings.epigraph,
    "data-headpiece": g.openings.headpiece,
    "data-scene": g.breaks.scene,
    "data-close-mark": g.breaks.close === "base" ? look.marks.close : g.breaks.close,
    "data-sections": g.breaks.sections,
    "data-choice-mark": g.choices.mark === "base" ? look.marks.choice : g.choices.mark,
    "data-legend": g.choices.legend,
    "data-told": g.choices.told,
    "data-doc-tint": g.documents.tint,
    "data-doc-rule": g.documents.rule,
    "data-doc-letter": g.documents.letter,
    "data-doc-diary": g.documents.diary,
    "data-doc-telegram": g.documents.telegram,
    "data-doc-testimony": g.documents.testimony,
    "data-doc-cutting": g.documents.cutting,
    "data-doc-case-file": g.documents.caseFile,
    "data-arrival": g.motion.arrival,
    "data-reveal": g.motion.reveal,
    "data-tempo": g.motion.tempo,
    "data-picture-frequency": g.pictures.frequency,
    "data-cover": g.pictures.cover,
    "data-footnotes": g.marginalia.footnotes,
    "data-whos-who": g.marginalia.whosWho,
    "data-running-head": g.words.runningHead,
    "data-night": isKit(look) && look.night ? "available" : "none",
  };
}

/** The page's own words: text for the page to set, never markup or style. */
export function kitWords(look: Look | Kit): Groups["words"] {
  return groupsOf(look).words;
}
