import type { Metadata } from "next";
import Link from "next/link";
import { Masthead } from "@/components/Masthead";
import { Options } from "@/components/Options";
import fm from "@/components/FrontMatter.module.css";
import { GENRES, LENGTHS, TONES, WORLDS, type Genre, type Length, type WorldId } from "@/lib/catalogue";
import samples from "../samples.module.css";
import styles from "./commission.module.css";

export const metadata: Metadata = { title: "Commission a title" };

const genres = Object.keys(GENRES) as Genre[];

export default function Commission() {
  return (
    <>
      <Masthead
        aside={
          <Link href="/samples" className="textlink">
            All samples
          </Link>
        }
      >
        <span>Commission a title</span>
      </Masthead>
      <main id="main" className={fm.column}>
        <h1 className={fm.heading}>Commission a title</h1>
        <p className={fm.lede}>
          Set the terms, and three new titles are printed for you alone. Tonight’s titles are the
          same for everyone; a commission is yours.
        </p>
        <p className={samples.synthetic}>Sample title, synthetic.</p>

        <form action="/samples/commission/titles" method="get" className={styles.form}>
          <Options
            name="world"
            legend="World"
            columns={2}
            options={(Object.keys(WORLDS) as WorldId[]).map((w) => ({
              value: w,
              label: WORLDS[w].name,
              detail: WORLDS[w].source,
            }))}
            defaultValue="holmes"
          />
          <Options
            name="genre"
            legend="Genre"
            hint="Each genre has its own band colour on the cover."
            columns={3}
            options={genres.map((g) => ({ value: g, label: GENRES[g].label, swatch: `var(--${g})` }))}
            defaultValue="mystery"
          />
          <Options
            name="thread"
            legend="A second thread"
            hint="A smaller story woven through the main one. It shows as a thinner band."
            columns={4}
            options={[
              { value: "none", label: "None" },
              ...genres.map((g) => ({ value: g, label: GENRES[g].label, swatch: `var(--${g})` })),
            ]}
            defaultValue="none"
          />
          <Options
            name="tone"
            legend="Tone"
            options={TONES.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))}
            defaultValue="wry"
          />
          <Options
            name="length"
            legend="Length"
            columns={3}
            options={(Object.keys(LENGTHS) as Length[]).map((l) => ({
              value: l,
              label: LENGTHS[l].label,
              detail: `about ${LENGTHS[l].chapters} chapters`,
            }))}
            defaultValue="medium"
          />
          <div className={fm.actions}>
            <button type="submit" className="button">
              Commission three titles
            </button>
            <Link href="/samples" className="textlink">
              Back to the samples
            </Link>
          </div>
        </form>
      </main>
    </>
  );
}
