import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { requireAuthor } from "@/src/auth/access";
import { editingEnabled } from "@/src/world/edits";
import { Room } from "./room";

export default function WorldsLayout({ children }: { children: ReactNode }) {
  return (
    <Room>
      <Suspense fallback={null}>
        <AuthorsOnly>{children}</AuthorsOnly>
      </Suspense>
    </Room>
  );
}

/**
 * With editing on, the builder is for authors, and nothing of it is sent to anyone else: not its masthead, its links or its
 * headings, which a page's own check (every page and action still makes one) would otherwise leave in the first bytes of a
 * response it then turns into a 404. Off, the read-only worlds stay open to all.
 */
async function AuthorsOnly({ children }: { children: ReactNode }) {
  await connection();
  if (editingEnabled()) await requireAuthor();
  return children;
}
