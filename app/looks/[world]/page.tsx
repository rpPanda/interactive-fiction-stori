import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Masthead } from "@/components/Masthead";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { PLACES } from "@/lib/reading";
import { LookEditor } from "./LookEditor";
import "@/lib/font-faces.css";

const SAMPLE_TITLE: Record<WorldId, string> = { holmes: "lamplighters-ledger", austen: "winter-engagement" };

function worldOf(id: string) {
  return id in WORLDS ? (id as WorldId) : null;
}

export function generateStaticParams() {
  return Object.keys(WORLDS).map((world) => ({ world }));
}

export async function generateMetadata({ params }: PageProps<"/looks/[world]">): Promise<Metadata> {
  const world = worldOf((await params).world);
  return { title: world ? `The look of ${WORLDS[world].name}` : "Not found" };
}

export default async function LookPage({ params }: PageProps<"/looks/[world]">) {
  const world = worldOf((await params).world);
  if (!world) notFound();
  return (
    <>
      <Masthead
        aside={
          <Link href="/" className="textlink">
            Tonight’s titles
          </Link>
        }
      >
        <span>Look editor</span>
        <span>{WORLDS[world].name}</span>
      </Masthead>
      <LookEditor
        world={world}
        worldName={WORLDS[world].name}
        sampleSlug={SAMPLE_TITLE[world]}
        places={Object.values(PLACES[world]).map((p) => ({ name: p.name, subject: p.subject }))}
        otherWorlds={(Object.keys(WORLDS) as WorldId[])
          .filter((w) => w !== world)
          .map((w) => ({ id: w, name: WORLDS[w].name }))}
      />
    </>
  );
}
