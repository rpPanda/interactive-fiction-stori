import Link from "next/link";
import { Suspense } from "react";
import { Colophon } from "@/components/Colophon";
import { Masthead } from "@/components/Masthead";
import { Shelf, type InProgress } from "@/components/Shelf";
import { SAMPLE_IN_PROGRESS, TONIGHT, tonightsTitles } from "@/lib/catalogue";

const titles = tonightsTitles();

type SampleState = "first" | "returning" | "other-device" | "generating";

function shelfFor(state: SampleState | undefined) {
  const label = "Tonight’s titles";
  if (state === "generating") return <Shelf titles={titles} label={label} emerge />;
  if (state === "first") return <Shelf titles={titles} label={label} />;
  if (state === "returning" || state === "other-device") {
    const inProgress: InProgress = { ...SAMPLE_IN_PROGRESS, elsewhere: state === "other-device", sample: true };
    return <Shelf titles={titles} label={label} inProgress={inProgress} />;
  }
  return <Shelf titles={titles} label={label} inProgress="browser" />;
}

export default function TonightsTitles({ searchParams }: PageProps<"/">) {
  return (
    <>
      <Masthead
        aside={
          <Link href="/commission" className="textlink">
            Commission a title
          </Link>
        }
      >
        <h1>Tonight’s titles</h1>
        <span>{TONIGHT.date}</span>
      </Masthead>
      <main>
        <Suspense fallback={<Shelf titles={titles} label="Tonight’s titles" />}>
          {searchParams.then(({ state }) => shelfFor(state as SampleState | undefined))}
        </Suspense>
      </main>
      <Colophon />
    </>
  );
}
