import { connection } from "next/server";
import type { ReactNode } from "react";
import { requireSuperadmin } from "@/src/auth/access";
import { Room } from "../worlds/room";

// Nothing of the admin pages, not even the masthead, goes to anyone but the superadmin. The check runs before anything is sent,
// so everyone else gets a real 404, and navigation waits for it.
export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await connection();
  await requireSuperadmin();
  return <Room>{children}</Room>;
}
