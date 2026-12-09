"use client";

import { useRouter } from "next/navigation";
import q from "./questions.module.css";

/** The groups as a menu, for a screen too narrow for their list. */
export function GroupSelect({ options, current }: { options: { href: string; label: string }[]; current: string }) {
  const router = useRouter();
  return (
    <label className={q.groupPick}>
      <span className={q.sr}>Questions about</span>
      <select className={q.select} value={current} onChange={(e) => router.push(e.target.value)}>
        {options.map((o) => (
          <option key={o.href} value={o.href}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
