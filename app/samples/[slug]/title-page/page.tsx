import { notFound, redirect } from "next/navigation";
import { allTitles, getTitle } from "@/lib/catalogue";

// The title page is the edition page now. Old links land there.
export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export default async function TitlePageRoute({ params }: PageProps<"/samples/[slug]/title-page">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  redirect(`/samples/${t.slug}/edition`);
}
