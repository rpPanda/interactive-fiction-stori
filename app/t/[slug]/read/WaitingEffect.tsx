"use client";

import type { MutableRefObject, RefObject } from "react";
import type { Genre } from "@/lib/catalogue";
import { CandleEffect } from "./CandleEffect";
import { FogEffect } from "./FogEffect";
import { LanternEffect } from "./LanternEffect";

export type WaitingEffectKind = "fog" | "lantern" | "candles";

export type WaitingEffectProps = {
  imageRef: RefObject<HTMLImageElement | null>;
  imageSrc: string | null;
  activateRef: MutableRefObject<(() => void) | null>;
  onActivationAvailabilityChange?: (available: boolean) => void;
  paused: boolean;
  reducedMotion: boolean;
};

export const WAITING_EFFECT_COPY: Record<WaitingEffectKind, { action: string; hint: string; pane: string }> = {
  fog: { action: "Wipe the window", hint: "Drag a finger or pointer across the glass.", pane: "A view through the mist" },
  lantern: { action: "Light the lantern", hint: "Move the light through the darkness.", pane: "A lantern in the dark" },
  candles: { action: "Light a candle", hint: "Tap the glass to warm the scene.", pane: "A candlelit view" },
};

export function waitingEffectFor(genre: Genre): WaitingEffectKind {
  switch (genre) {
    case "mystery":
      return "lantern";
    case "romance":
      return "candles";
    case "adventure":
      return "fog";
    default:
      return "fog";
  }
}

/** One typed seam keeps the story image, motion preference, keyboard action, and parent hand-off shared. */
export function WaitingEffect({ kind, ...props }: WaitingEffectProps & { kind: WaitingEffectKind }) {
  switch (kind) {
    case "fog":
      return <FogEffect {...props} />;
    case "candles":
      return <CandleEffect {...props} />;
    case "lantern":
      return <LanternEffect {...props} />;
  }
}
