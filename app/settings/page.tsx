import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { currentReader, type Reader } from "@/src/identity/reader";
import { keysEnabled } from "@/src/keys/crypto";
import { openReaderKey, readerKeySettings, type ReaderKeySettings } from "@/src/keys/store";
import { CATALOG, offeredModels, pinnedModel, PRESETS, presetModels, PROVIDER_IDS, type ProviderId, type Role } from "@/src/llm/catalog";
import { chapterEstimateUsd, planningEstimateUsd, roughUsd } from "@/src/llm/estimate";
import { liveModels, modelAvailable } from "@/src/llm/models-live";
import { readerMonthSpend } from "@/src/llm/spend";
import { storyDb } from "@/src/story/service";
import { DeleteKey, KeyForm, TestKey } from "./KeyForms";
import { CapForm, ModelsForm, type ModelOption, type PresetView, type RoleView } from "./ModelsForm";
import styles from "./settings.module.css";

export const metadata: Metadata = { title: "Your own key" };

const ROLE_WORDS: Record<Role, { label: string; hint: string }> = {
  strong: { label: "Planning", hint: "plans the whole story before chapter one" },
  prose: { label: "Writing", hint: "writes each chapter" },
  small: { label: "Checks", hint: "the small jobs: choices, titles, memory, spoiler checks" },
};

const PRESET_WORDS: Record<(typeof PRESETS)[number], { label: string; blurb: string }> = {
  best: { label: "Best", blurb: "The strongest models. It costs the most." },
  balanced: { label: "Balanced", blurb: "Good prose at a fair price." },
  thrifty: { label: "Thrifty", blurb: "Smaller models. It costs least, and the prose is plainer." },
};

const dateOf = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default function SettingsPage() {
  return (
    <>
      <Masthead
        aside={
          <Link href="/books" className="textlink">
            Your books
          </Link>
        }
      >
        <strong>Your own key</strong>
      </Masthead>
      <main className={styles.page}>
        <Suspense fallback={null}>
          <Settings />
        </Suspense>
      </main>
    </>
  );
}

async function Settings() {
  await connection();
  if (!keysEnabled()) {
    return (
      <>
        <h1 className={styles.headline}>Your own key</h1>
        <p className={styles.lede}>Keys cannot be saved on this server, so this page has nothing to set.</p>
      </>
    );
  }
  const reader = await currentReader();
  const db = storyDb();
  const saved = reader ? await readerKeySettings(db, reader.id) : null;
  const spent = reader && saved ? await readerMonthSpend(db, reader.id) : 0;

  return (
    <>
      <h1 className={styles.headline}>Your own key</h1>
      <p className={styles.lede}>
        Bring a key from OpenAI, Anthropic or OpenCode, and your stories, the titles you ask for and the books you build are
        paid for on your own account instead of the site’s.
      </p>

      <section className={styles.section} aria-labelledby="key-heading">
        <h2 id="key-heading" className={styles.heading}>
          {saved ? "Your key" : "Add a key"}
        </h2>
        {saved ? (
          <>
            <p className={styles.saved}>
              <strong>{CATALOG[saved.provider].label}</strong> <span className={styles.hint}>{saved.hint}</span>
            </p>
            <p className={styles.meta}>
              {saved.readable ? `Saved ${dateOf(saved.updatedAt)}.` : "This key was sealed under another server key and has to be entered again."}
            </p>
            {saved.readable ? (
              <div className={styles.row}>
                <TestKey />
                <DeleteKey />
              </div>
            ) : null}
          </>
        ) : null}
        <KeyForm
          providers={PROVIDER_IDS.map((id) => ({ id, label: CATALOG[id].label }))}
          defaultProvider={saved?.provider ?? "openai"}
          replacing={!!saved}
        />
      </section>

      {saved ? (
        <>
          <section className={styles.section} aria-labelledby="models-heading">
            <h2 id="models-heading" className={styles.heading}>
              Models
            </h2>
            <p className={styles.lede}>Which models write for you. Planning, writing and checks can each run on a different one.</p>
            <Suspense fallback={<Models saved={saved} live={null} />}>
              <LiveModels saved={saved} reader={reader!} />
            </Suspense>
          </section>

          <section className={styles.section} aria-labelledby="limit-heading">
            <h2 id="limit-heading" className={styles.heading}>
              Monthly limit
            </h2>
            <p className={styles.spent}>
              This month on your key: <strong>{spent > 0 && spent < 0.005 ? "under $0.01" : `about $${spent.toFixed(2)}`}</strong>
              <span className={styles.meta}> (our estimate from list prices; your provider’s bill is the record)</span>
            </p>
            <CapForm key={saved.capUsd ?? "none"} capUsd={saved.capUsd} />
          </section>
        </>
      ) : null}

      <section className={styles.section} aria-labelledby="notes-heading">
        <h2 id="notes-heading" className={styles.heading}>
          What to know
        </h2>
        <ul className={styles.notes}>
          <li>
            Your key is used for your stories, the titles you ask for and your book builds. Covers are drawn with your OpenAI key, or by
            the site if your key is from Anthropic or OpenCode.
          </li>
          <li>It is saved encrypted, used only on our server, and never shown again. Only its first and last few characters are kept to show you.</li>
          {!reader || reader.kind === "anonymous" ? <li>This key stays with this browser. Sign in to keep it on your account.</li> : null}
          <li>
            OpenCode: use a pay-as-you-go key from the OpenCode Console, not an OpenCode Go key. What OpenCode lets you do with your
            credentials is set out in its own terms, which are yours to read.
          </li>
        </ul>
      </section>
    </>
  );
}

/** The provider's own list of usable models is read only on the server, and may take a moment; the form shows first without it. */
async function LiveModels({ saved, reader }: { saved: ReaderKeySettings; reader: Reader }) {
  const opened = saved.readable ? await openReaderKey(storyDb(), reader.id) : null;
  const live = opened ? await liveModels(opened.provider, opened.provider === "opencode" ? null : opened.apiKey) : null;
  return <Models saved={saved} live={live} />;
}

function Models({ saved, live }: { saved: ReaderKeySettings; live: Set<string> | null }) {
  const provider: ProviderId = saved.provider;
  const nameOf = (model: string) => pinnedModel(provider, model)?.label ?? model;

  const presets: PresetView[] = PRESETS.map((id) => {
    const models = presetModels(provider, id);
    const chapter = chapterEstimateUsd(models);
    const planning = planningEstimateUsd(models);
    return {
      id,
      ...PRESET_WORDS[id],
      roles: (["strong", "prose", "small"] as const).map((role) => ({ role: ROLE_WORDS[role].label, model: nameOf(models[role]) })),
      chapter: chapter === null ? null : `${roughUsd(chapter)} a chapter`,
      planning: planning === null ? null : `Planning a story: ${roughUsd(planning)}, once`,
    };
  });

  const options: ModelOption[] = offeredModels(provider).map((m) => ({ id: m.id, label: m.label, unavailable: !modelAvailable(live, m.id) }));
  const usable = options.find((o) => !o.unavailable)?.id ?? options[0]?.id ?? "";
  const roles: RoleView[] = (["strong", "prose", "small"] as const).map((id) => {
    const current = options.find((o) => o.id === saved.models[id]);
    return { id, ...ROLE_WORDS[id], value: current && !current.unavailable ? current.id : usable };
  });
  const anyUnavailable = options.some((o) => o.unavailable);

  return (
    <ModelsForm
      key={`${saved.preset}:${Object.values(saved.models).join(",")}:${anyUnavailable}`}
      presets={presets}
      roles={roles}
      options={options}
      preset={saved.preset}
      anyUnavailable={anyUnavailable}
    />
  );
}
