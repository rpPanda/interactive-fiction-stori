import type { ReactNode } from "react";
import { Room } from "../worlds/room";

export default function WorksLayout({ children }: { children: ReactNode }) {
  return <Room>{children}</Room>;
}
