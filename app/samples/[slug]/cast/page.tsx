import { notFound, redirect } from "next/navigation";
import { allTitles, getTitle } from "@/lib/catalogue";

// The cast is on the edition page now. Old links land there.
export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export default async function CastPage({ params }: PageProps<"/samples/[slug]/cast">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  redirect(`/samples/${t.slug}/edition`);
}
