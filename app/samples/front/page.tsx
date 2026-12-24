import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { Shelf } from "@/components/Shelf";
import { TONIGHT, tonightsTitles } from "@/lib/catalogue";
import { sampleInProgress, sampleShelfTitle } from "@/lib/samples";

export const metadata: Metadata = { title: "Front page, a sample" };

const titles = tonightsTitles().map(sampleShelfTitle);

type SampleState = "first" | "returning" | "other-device" | "generating";

function shelfFor(state: SampleState | undefined) {
  const label = "Tonight’s titles, samples";
  if (state === "generating") return <Shelf titles={titles} label={label} emerge />;
  if (state === "first") return <Shelf titles={titles} label={label} />;
  if (state === "returning" || state === "other-device") {
    return <Shelf titles={titles} label={label} inProgress={sampleInProgress(state === "other-device")} />;
  }
  return <Shelf titles={titles} label={label} inProgress="browser" />;
}

export default function SampleFront({ searchParams }: PageProps<"/samples/front">) {
  return (
    <>
      <Masthead
        aside={
          <Link href="/samples" className="textlink">
            All samples
          </Link>
        }
      >
        <h1>Front page, a sample</h1>
        <span>{TONIGHT.date}</span>
      </Masthead>
      <main id="main">
        <Suspense fallback={<Shelf titles={titles} label="Tonight’s titles, samples" />}>
          {searchParams.then(({ state }) => shelfFor(state as SampleState | undefined))}
        </Suspense>
      </main>
    </>
  );
}
