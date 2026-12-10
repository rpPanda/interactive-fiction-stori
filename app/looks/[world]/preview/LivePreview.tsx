"use client";
// The reading page, as the kit editor's preview: the same Reader the samples use, given the kit the editor posts. The
// editor and this page are one origin, so a message is taken only from the page that frames this one, and only a kit that
// passes checkKit is shown; anything else leaves the last good one in place.

import { useEffect, useState } from "react";
import { Reader } from "@/app/t/[slug]/read/Reader";
import type { WorldId } from "@/lib/catalogue";
import { checkKit, type Kit } from "@/lib/kit";
import type { ReadTitle } from "@/lib/read-title";
import type { SamplePaths } from "@/lib/reading";
import type { Place } from "@/lib/reading-text";
import type { SampleStory } from "@/lib/story";
import { nightOf } from "@/src/looks/kit-edit";

/**
 * The key the Reader looks a look-editor draft up under, for a sample: one nothing writes to, so a draft left in this
 * browser by an older editor can never stand in for the kit being previewed.
 */
const NO_DRAFT = "kit-preview" as WorldId;

export function LivePreview({ title, story, places, paths, saved }: { title: ReadTitle; story: SampleStory | null; places: Record<string, Place>; paths: SamplePaths; saved: Kit }) {
  const [kit, setKit] = useState<Kit>(saved);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      const data = e.data as { type?: unknown; kit?: unknown; night?: unknown } | null;
      if (data?.type !== "kit") return;
      const { kit: sent, problems } = checkKit(data.kit);
      if (sent && !problems.length) setKit(data.night === true ? nightOf(sent) : sent);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "ready" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <>
      {/* The Reader's own note about a draft look says "no draft" here, which is not the case: the kit is posted, not drafted. */}
      <style>{`[class*="previewNote"] { display: none; }`}</style>
      <Reader slug={title.slug} title={{ ...title, world: NO_DRAFT }} story={story} look={kit} samples sampleData={{ places, paths }} />
    </>
  );
}
