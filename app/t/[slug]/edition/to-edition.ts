import { redirect } from "next/navigation";
import { connection } from "next/server";

/** The old cast, note and title-page addresses of a live title: one page, Your edition, replaced all three. */
export async function toEdition(params: Promise<{ slug: string }>) {
  await connection();
  return redirect(`/t/${encodeURIComponent((await params).slug)}/edition`);
}
