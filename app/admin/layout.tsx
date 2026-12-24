import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { requireSuperadmin } from "@/src/auth/access";
import { Room } from "../worlds/room";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Room>
      <Suspense fallback={null}>
        <SuperadminOnly>{children}</SuperadminOnly>
      </Suspense>
    </Room>
  );
}

/** Nothing of the page, not even its masthead, goes to anyone but the superadmin. */
async function SuperadminOnly({ children }: { children: ReactNode }) {
  await connection();
  await requireSuperadmin();
  return children;
}
