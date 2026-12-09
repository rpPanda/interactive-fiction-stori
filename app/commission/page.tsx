import { redirect } from "next/navigation";

// The world page replaces commissioning; the old form lives under /samples/commission.
export default function Commission() {
  redirect("/");
}
