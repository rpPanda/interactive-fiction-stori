import { notFound, redirect } from "next/navigation";
import { allTitles, getTitle } from "@/lib/catalogue";

// The opening is now the first screen of the reading page. Old links land there.
export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export default async function OpeningPage({ params }: PageProps<"/samples/[slug]/opening">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  redirect(`/samples/${t.slug}/read`);
}
