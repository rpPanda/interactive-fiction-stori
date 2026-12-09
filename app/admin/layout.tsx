import type { ReactNode } from "react";
import { Room } from "../worlds/room";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <Room>{children}</Room>;
}
