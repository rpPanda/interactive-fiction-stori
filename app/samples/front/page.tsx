import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { Shelf, type InProgress } from "@/components/Shelf";
import { SAMPLE_IN_PROGRESS, TONIGHT, tonightsTitles } from "@/lib/catalogue";

export const metadata: Metadata = { title: "Front page, a sample" };

const titles = tonightsTitles();

type SampleState = "first" | "returning" | "other-device" | "generating";

function shelfFor(state: SampleState | undefined) {
  const label = "Tonight’s titles, samples";
  if (state === "generating") return <Shelf titles={titles} label={label} emerge samples />;
  if (state === "first") return <Shelf titles={titles} label={label} samples />;
  if (state === "returning" || state === "other-device") {
    const inProgress: InProgress = { ...SAMPLE_IN_PROGRESS, elsewhere: state === "other-device", sample: true };
    return <Shelf titles={titles} label={label} inProgress={inProgress} samples />;
  }
  return <Shelf titles={titles} label={label} inProgress="browser" samples />;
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
      <main>
        <Suspense fallback={<Shelf titles={titles} label="Tonight’s titles, samples" samples />}>
          {searchParams.then(({ state }) => shelfFor(state as SampleState | undefined))}
        </Suspense>
      </main>
    </>
  );
}
