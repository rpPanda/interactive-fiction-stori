"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { recordOpenIntent } from "@/src/auth/safe-next";

/** A sign-in or sign-up link from a title's first chapter. Its click is what lets the book open when the reader comes back. */
export function OpenIntentLink({ slug, href, className, choice, children }: { slug: string; href: string; className: string; choice?: string; children: ReactNode }) {
  return (
    <Link href={href} className={className} onClick={() => recordOpenIntent(window.localStorage, slug, Date.now(), choice)}>
      {children}
    </Link>
  );
}
