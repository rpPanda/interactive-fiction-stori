import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getTitle } from "@/lib/catalogue";
import { sampleReadTitle } from "@/lib/read-title";
import { getStory, SAMPLE_PATHS } from "@/lib/reading";
import { PLACES } from "@/lib/reading-text";
import { savedKit } from "@/src/looks/author";
import { viewerDb } from "@/src/viewer/queries";
import { LivePreview } from "./LivePreview";
import { authorizeKitEditor } from "../resolve";
import "@/lib/font-faces.css";

export const metadata = { title: "Preview" };

/**
 * The reading page itself, on a sample story, in whatever kit the editor sends it. The editor frames this page and posts
 * the kit it is working on; until it does, the page wears the kit the world has saved. Only a reader who may edit the
 * world opens it, as for the editor.
 */
export default function PreviewPage({ params }: PageProps<"/looks/[world]/preview">) {
  return (
    <Suspense fallback={null}>
      <Frame params={params} />
    </Suspense>
  );
}

async function Frame({ params }: Pick<PageProps<"/looks/[world]/preview">, "params">) {
  await connection();
  const found = await authorizeKitEditor((await params).world);
  const title = found === "unbuilt" ? null : getTitle(found.sample);
  if (found === "unbuilt" || !title) notFound();
  const kit = await savedKit(viewerDb(), found.worldId, found.baseline);
  return <LivePreview title={sampleReadTitle(title)} story={getStory(title.slug)} places={PLACES[title.world]} paths={SAMPLE_PATHS} saved={kit} />;
}
