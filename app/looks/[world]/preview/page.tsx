import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { savedKit } from "@/src/looks/author";
import { SAMPLE_PATHS, SAMPLE_STORY, SAMPLE_TITLE } from "@/src/looks/sample-chapter";
import { viewerDb } from "@/src/viewer/queries";
import { LivePreview } from "./LivePreview";
import { authorizeKitEditor } from "../resolve";
import "@/lib/font-faces.css";

export const metadata = { title: "Preview" };

/**
 * The reading page itself, on a sample chapter (src/looks/sample-chapter.ts), in whatever kit the editor sends it. The
 * editor frames this page and posts the kit it is working on; until it does, the page wears the kit the world has saved.
 * Only a reader who may edit the world opens it, as for the editor.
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
  if (found === "unbuilt") notFound();
  const kit = await savedKit(viewerDb(), found.worldId, found.baseline);
  return <LivePreview title={SAMPLE_TITLE} story={SAMPLE_STORY} paths={SAMPLE_PATHS} saved={kit} />;
}
