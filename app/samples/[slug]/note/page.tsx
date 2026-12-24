import { notFound, redirect } from "next/navigation";
import { allTitles, getTitle } from "@/lib/catalogue";

// The note on this edition is on the edition page now. Old links land there.
export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export default async function NotePage({ params }: PageProps<"/samples/[slug]/note">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  redirect(`/samples/${t.slug}/edition`);
}
