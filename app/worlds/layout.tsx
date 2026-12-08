import type { ReactNode } from "react";
import { Room } from "./room";

export default function WorldsLayout({ children }: { children: ReactNode }) {
  return <Room>{children}</Room>;
}
