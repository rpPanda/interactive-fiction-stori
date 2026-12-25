import type { CSSProperties, ReactNode } from "react";
import type { Kit } from "@/lib/kit";
import { lighterThan, lookStyle, type Look } from "@/lib/look";
import styles from "./Paper.module.css";

/** Part of the way in printed on a world's own paper, in its inks and faces (`--head`, `--body`). With no look it is the greyboard. */
export function Paper({ look, className, children }: { look: Look | Kit | null; className?: string; children: ReactNode }) {
  if (!look) return <div className={className}>{children}</div>;
  return (
    <div className={[styles.paper, className].filter(Boolean).join(" ")} style={lookStyle(look) as CSSProperties} data-dark={lighterThan(look.colors.ink, look.colors.ground) || undefined}>
      {children}
    </div>
  );
}
