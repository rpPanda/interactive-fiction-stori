import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { requireWorld } from "@/src/auth/access";
import { publicDiscoveryOn } from "@/src/auth/site";
import "@/lib/font-faces.css";
import { lookStyle } from "@/lib/look";
import { freePlans } from "@/src/story/pool";
import { deskTitles, worldSlug } from "@/src/story/titles";
import { getAlwaysTrue, getFront, missingBeforeReady, openQuestions, rightsSentence, suggestRating, testOpening, type TestOpening } from "@/src/viewer/author";
import { looksFor } from "@/src/viewer/look";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { peopleChecked } from "@/src/viewer/people";
import { getProfile, passageHref, topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { currentState, editingEnabled } from "@/src/world/edits";
import { DIALS, DIAL_KEYS, dialLines, dialWords, VIBE_ERA_MAX, VIBE_TEXT_MAX } from "@/lib/vibe";
import { RATING_LABEL, RATINGS } from "@/src/world/operations";
import { discoveryConsent, listingBlocks, readiness, type DiscoveryConsent } from "@/src/world/ready";
import { pinFor, publishedVersions } from "@/src/world/snapshot";
import { ActionForm } from "../../edit-form";
import { LastEdit } from "../../last-edit";
import { LISTING_BLOCKS, TAKEN_DOWN, WHO_CAN_READ, type ListingBlock } from "@/src/publishing/messages";
import { visibilityOf } from "@/src/publishing/visibility";
import { ConfirmRights, DiscoveryForm, MarkReady, PublishVersion, RatingForm, RollBack, TakeOffShelf, WhoCanRead } from "../../ready-forms";
import { unconfirmedSources } from "@/src/publishing/rights";
import { ControlsForm } from "../../controls-form";
import { PACK_CHOICES } from "../../controls-data";
import { Masthead } from "../../room";
import a from "../../author.module.css";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Ready for a story" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string }> };

export default function ReadyPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={a.page} />
        </>
      }
    >
      <Ready {...props} />
    </Suspense>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const versionDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

type Line = { key: string; state: string; note?: string; title: string; subtitle?: string; todo?: boolean; now: ReactNode; change?: ReactNode };

async function Ready({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const unconfirmed = await unconfirmedSources(db, worldId);
  const search = publicDiscoveryOn() ? await discoveryConsent(db, worldId) : null;
  const [front, open, looks, ready, { profile }, always, opening, labels, plans, people, slug, versions, latest, held, characters, desk] = await Promise.all([
    getFront(db, worldId),
    openQuestions(db, worldId),
    looksFor(db, worldId),
    readiness(db, worldId),
    getProfile(db, worldId),
    getAlwaysTrue(db, worldId),
    testOpening(db, worldId),
    topLabels(db, worldId),
    freePlans(db, worldId),
    peopleChecked(db, worldId),
    worldSlug(db, worldId),
    publishedVersions(db, worldId),
    db.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId).executeTakeFirst(),
    currentState(db, worldId),
    db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("status", "=", "active").where("kind", "=", "character").orderBy("mention_count", "desc").orderBy("name").limit(60).execute(),
    deskTitles(db, worldId),
  ]);
  const brief = held.brief?.brief ?? null;
  const inUse = versions.find((v) => v.inUse);
  // Changes made after the version in use, which no new story reads until the next publish.
  const unpublished = versions.length > 0 && Number(latest?.seq ?? 0) !== (await pinFor(db, worldId));
  const editing = editingEnabled();
  const base = `/worlds/${worldId}`;
  const unit = unitWord(labels);
  const missing = missingBeforeReady({ look: Boolean(looks.current), rating: ready.rating });
  const note = profile.rating?.text;
  const suggested = suggestRating(note);
  const rights = front[0];
  const blocks = listingBlocks(world, ready);
  const ratingOptions = RATINGS.map((r) => ({ value: r, label: RATING_LABEL[r] }));

  const lines: Line[] = [
    {
      key: "rights",
      state: rights ? "Done" : "To do",
      note: "Required",
      title: "Rights",
      todo: !rights,
      now: <p>{rights ? <>{rightsSentence(rights.rightsBasis)} <span className={a.meta}>{dateFormat.format(rights.broughtIn)}</span></> : "No book has been brought in."}</p>,
      change: rights ? <span className={a.meta}>Your answer when you brought it in</span> : null,
    },
    {
      key: "questions",
      state: open ? `${open} open` : "None open",
      note: "Not required",
      title: "Questions that shape stories",
      now: <p>{open ? "Mark it ready now and stories leave those readings out; answer them later and stories from then on use your answers." : "Nothing is waiting for an answer."}</p>,
      change: (
        <Link href={`${base}/questions`} className={a.link}>
          Questions
        </Link>
      ),
    },
    ...(people.total
      ? [
          {
            key: "people",
            state: `${people.checked} of ${people.total}`,
            note: "Not required",
            title: "Your main people",
            now: (
              <p>
                {people.checked
                  ? `You’ve checked ${people.checked} of the ${people.total} people stories meet most.${people.checked < people.total ? ` The other ${people.total - people.checked} are used as we read them.` : ""}`
                  : `You haven’t checked any of the ${people.total} people stories meet most yet. Until you do, they are used as we read them.`}
              </p>
            ),
            change: (
              <Link href={`${base}/people`} className={a.link}>
                People
              </Link>
            ),
          } satisfies Line,
        ]
      : []),
    {
      key: "page",
      state: looks.current ? "Done" : "To do",
      note: "Required",
      title: "The page stories are read on",
      todo: !looks.current,
      now: <p>{looks.current ? `${looks.current.look.name}. How every story in this world looks: its paper, inks and two typefaces.` : "Not chosen. How every story in this world looks: its paper, inks and two typefaces."}</p>,
      change: (
        <Link href="#the-page" className={a.link}>
          {looks.current ? "Change below" : "Choose below"}
        </Link>
      ),
    },
    {
      key: "rating",
      state: ready.rating ? "Done" : "To do",
      note: "Required",
      title: "Rating",
      todo: !ready.rating,
      now: <p>{ready.rating ? `${RATING_LABEL[ready.rating]}. Every chapter is written to it, and read again against it before a reader sees it.` : "Not chosen. Who stories set here are suitable for; every chapter is written to it, and read again against it before a reader sees it."}</p>,
      change: (
        <Link href="#rating" className={a.link}>
          {ready.rating ? "Change below" : "Choose below"}
        </Link>
      ),
    },
    {
      key: "always",
      state: "Done",
      note: always.confirmed.length ? `${always.confirmed.length} ${always.confirmed.length === 1 ? "thing" : "things"}` : "None yet",
      title: "Always true",
      subtitle: "Held in every new story",
      now: (
        <>
          {always.confirmed.length ? (
        <ul className={a.facts}>
          {always.confirmed.map((inv) => (
            <li key={inv.text}>
              <span>{inv.text}</span>
              <span className={a.whereIn}>
                {inv.passages.slice(0, 2).map((p) => (
                  <Link key={p} href={passageHref(p)} className={a.link}>
                    {passageLabel(p, unit, false)}
                  </Link>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing has been confirmed as always true.{always.proposed ? ` ${always.proposed} proposed ${always.proposed === 1 ? "is" : "are"} waiting for you to confirm.` : ""}</p>
      )}
          <p className={a.hint}>A new story whose plan goes against one of these, or against a rule of the world you marked hard, is refused and planned again. Rules that only shape the telling are given to every chapter’s writer.</p>
        </>
      ),
      change: (
        <Link href={`${base}/story#true`} className={a.link}>
          {always.proposed ? `${always.proposed} to confirm` : "See them"}
        </Link>
      ),
    },
    ...(search
      ? [
          {
            key: "search",
            state: search.current ? "On" : "Off",
            note: "Not required",
            title: "Search engines",
            now: <p>{listingNow(search, blocks)}</p>,
            change: (
              <a href="#search" className={a.link}>
                {search.listed ? "Change below" : "Choose below"}
              </a>
            ),
          } satisfies Line,
        ]
      : []),
    {
      key: "romance",
      state: "Done",
      note: "Set by rule",
      title: "Never cast in a romance",
      subtitle: "Not yours to lift",
      now: <p>No story puts anyone in a romance unless the book shows they’re grown.</p>,
    },
  ];
  const todo = lines.filter((l) => l.todo).length;
  const wait = (open ? 1 : 0) + (people.total && people.checked < people.total ? 1 : 0) + (search && !search.current ? 1 : 0);
  const done = lines.length - todo - wait;

  return (
    <>
      <Masthead world={world} current="ready" note={ready.readyAt ? "Ready for a story" : "Not ready for a story yet"} />
      <main className={a.page}>
        {editing ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div className={a.intro}>
          <h1 className={a.title}>Ready for a story</h1>
          <p className={a.lede}>
            Everything that decides what a story set in {world.name} can draw on, on one sheet.{search ? " It also says whether search engines list its samples." : null}{" "}
            {ready.readyAt
              ? "It is marked ready; you can keep correcting it."
              : todo
                ? `${todo === 1 ? "One line still needs" : `${todo} lines still need`} you; the rest are done or can wait. No story is told in it until you mark it ready.`
                : "Nothing is left that has to be done. No story is told in it until you mark it ready."}
          </p>
          {!editing ? <p className={a.meta}>Editing is switched off on this server, so nothing here can be changed.</p> : null}
        </div>

        <section aria-labelledby="sheet-h">
          <h2 id="sheet-h" className="visually-hidden">
            Before a story can be told in it
          </h2>
          <div className={a.sheet}>
            <div className={a.sheetCols} aria-hidden="true">
              <span>State</span>
              <span>What it is</span>
              <span>Now</span>
              <span>Where to change it</span>
            </div>
            {lines.map((l) => (
              <div key={l.key} className={`${a.line} ${l.todo ? a.todo : ""}`}>
                <span className={a.lineState}>
                  {l.state}
                  {l.note ? <small>{l.note}</small> : null}
                </span>
                <h3>
                  {l.title}
                  {l.subtitle ? <small>{l.subtitle}</small> : null}
                </h3>
                <div className={a.now}>{l.now}</div>
                <div className={a.change}>{l.change}</div>
              </div>
            ))}
          </div>
          <p className={a.sheetFoot}>
            <b>
              {todo} required {todo === 1 ? "line" : "lines"} to do
            </b>{" "}
            · {wait} can wait · {done} done
          </p>
        </section>

        <section className={a.section} id="the-page" aria-labelledby="page-h">
          <div className={a.sectionHead}>
            <h2 id="page-h" className={s.heading}>
              The page stories are read on
            </h2>
            <span className={a.meta}>Shown smaller than readers see it</span>
          </div>
          <div className={a.brief}>
            <h3 className={a.briefHeading}>The feel you want</h3>
            {editing ? (
              <ActionForm fields={{ worldId }}>
                <label className={a.field}>
                  <span>In your own words (optional)</span>
                  <textarea name="text" rows={3} maxLength={VIBE_TEXT_MAX} className={a.input} defaultValue={brief?.text ?? ""} />
                </label>
                <label className={a.field}>
                  <span>Era or place, if you want to say it</span>
                  <input name="era" maxLength={VIBE_ERA_MAX} className={a.input} defaultValue={brief?.era ?? ""} placeholder="Taken from the world’s period when left empty" />
                </label>
                <div className={a.dials}>
                  {DIAL_KEYS.map((d) => (
                    <label key={d} className={a.field}>
                      <span>{DIALS[d].label}</span>
                      <select name={d} className={a.input} defaultValue={brief?.dials[d] === undefined ? "" : String(brief.dials[d])}>
                        <option value="">No preference</option>
                        {[-2, -1, 0, 1, 2].map((n) => (
                          <option key={n} value={n}>
                            {dialWords(d, n)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className={a.actions}>
                  <button type="submit" name="intent" value="brief.set" className={a.button}>
                    {brief ? "Change the description" : "Save the description"}
                  </button>
                  <Link href={`/looks/${worldId}`} className={a.link}>
                    Draft kits from it, and shape every part of the page
                  </Link>
                </div>
              </ActionForm>
            ) : (
              <p className={a.lede}>{brief ? [brief.text, brief.era, ...dialLines(brief)].filter(Boolean).join(" · ") : "Nothing described."}</p>
            )}
          </div>
          {looks.choices.length ? (
            <>
              <p className={a.lede}>
                {looks.choices.length === 1 ? "The look" : `${looks.choices.length} looks`} for this world, each set with {opening?.from === "story" ? "the opening of a test story written here" : "a passage from your book"}, so you see your world’s kind of prose in {looks.choices.length === 1 ? "it" : "them"}.
              </p>
              {opening ? <p className={a.sample}>{openingCaption(opening)}</p> : null}
              <div className={a.looks}>
                {looks.choices.map((c) => {
                  const inUse = looks.current?.source === c.source;
                  return (
                    <div key={c.choice} className={a.look}>
                      <div className={a.lookName}>
                        <b>{c.look.name}</b>
                        <span>{c.source === "published" ? "The page already made for this book" : "Drafted from your book"}</span>
                      </div>
                      <div className={a.proof} style={lookStyle(c.look)} role="img" aria-label={`${c.look.name}, a sample page`}>
                        <span className={a.proofNo}>Chapter one</span>
                        <p className={a.proofTitle}>{opening?.from === "story" ? opening.title : opening?.title ?? "A sample page"}</p>
                        {(opening?.paragraphs ?? []).map((p) => (
                          <p key={p}>{p}</p>
                        ))}
                      </div>
                      {editing ? (
                        <ActionForm fields={{ worldId, choice: c.choice, back: `${base}/ready` }}>
                          <button type="submit" name="intent" value="look.set" className={a.lookUse} aria-pressed={inUse} disabled={inUse}>
                            <b>{inUse ? `${c.look.name} is in use` : `Use ${c.look.name}`}</b>
                            {c.source === "published" ? null : <small>{c.rationale}</small>}
                          </button>
                        </ActionForm>
                      ) : (
                        <p className={a.hint}>{inUse ? "In use." : c.source === "published" ? null : c.rationale}</p>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className={a.hint}>Every look is checked for readability before readers see it: the size of the type, the length of a line, and how dark the ink is against the paper.</p>
            </>
          ) : (
            <p className={a.lede}>No look has been drafted for this world yet, so there is no page to choose.</p>
          )}
        </section>

        <section className={a.section} id="rating" aria-labelledby="rating-h" tabIndex={-1}>
          <h2 id="rating-h" className={s.heading}>
            Rating
          </h2>
          {note ? (
            <div className={a.oursRead}>
              <span className={a.label}>Our reading of your book</span>
              <blockquote>“{note}”</blockquote>
            </div>
          ) : null}
          {editing ? (
            <RatingForm worldId={worldId} options={ratingOptions} current={ready.rating} suggested={suggested} />
          ) : (
            <p className={a.lede}>{ready.rating ? RATING_LABEL[ready.rating] : "Not chosen."}</p>
          )}
        </section>

        <section className={a.section} id="who" aria-labelledby="who-h" tabIndex={-1}>
          <h2 id="who-h" className={s.heading}>
            Who can read it
          </h2>
          {editing ? (
            <>
              {unconfirmed.length && !world.removed_at ? <ConfirmRights worldId={worldId} sources={unconfirmed} /> : null}
              <WhoCanRead
                worldId={worldId}
                current={visibilityOf(world.visibility)}
                shareKey={world.share_key}
                worldPath={slug ? `/w/${slug}` : null}
                takenDown={Boolean(world.removed_at)}
              />
            </>
          ) : (
            <p className={a.lede}>{world.removed_at ? TAKEN_DOWN : WHO_CAN_READ.find((o) => o.value === visibilityOf(world.visibility))?.label}</p>
          )}
        </section>

        {search ? (
          <section className={a.section} id="search" aria-labelledby="search-h" tabIndex={-1}>
            <h2 id="search-h" className={s.heading}>
              Search engines
            </h2>
            {editing ? (
              <DiscoveryForm worldId={worldId} listed={search.listed} current={search.current} blocks={blocks} generation={Number(world.guest_edition_generation)} />
            ) : (
              <p className={a.lede}>{search.current ? "Search engines may list this world’s sample stories." : "Search engines do not list this world’s sample stories."}</p>
            )}
          </section>
        ) : null}

        <section className={a.section} id="defaults" aria-labelledby="defaults-h">
          <h2 id="defaults-h" className={s.heading}>
            Defaults and limits
          </h2>
          <p className={a.lede}>What stories set in {world.name} start from, and what none of them may do. Each reaches the stories that begin after it.</p>
          {editing ? (
            <ControlsForm
              worldId={worldId}
              current={held.controls ?? {}}
              genres={PACK_CHOICES.genre()}
              authors={PACK_CHOICES.author()}
              looks={PACK_CHOICES.look()}
              people={characters.map((c) => ({ id: c.id, label: c.name }))}
              reaches={versions.length ? "A change reaches new stories when you publish a version." : "A change reaches stories planned after it."}
            />
          ) : (
            <p className={a.lede}>Editing is switched off, so these cannot be changed.</p>
          )}
        </section>

        <section className={a.section} id="titles" aria-labelledby="titles-h">
          <div className={a.sectionHead}>
            <h2 id="titles-h" className={s.heading}>
              Titles
            </h2>
            <Link href={`${base}/titles`} className={a.link}>
              Open the title desk
            </Link>
          </div>
          <p className={a.lede}>
            {desk.length
              ? `${desk.filter((d) => d.state === "listed").length} on the shelf as readers see them${desk.some((d) => d.state === "approval") ? `, ${desk.filter((d) => d.state === "approval").length} waiting for your approval` : ""}${desk.some((d) => d.state === "unlisted") ? `, ${desk.filter((d) => d.state === "unlisted").length} taken off` : ""}${desk.some((d) => d.state === "failed") ? `, ${desk.filter((d) => d.state === "failed").length} that failed, with why` : ""}.`
              : "No title has been planned yet."}{" "}
            Approve a title, take it off the shelf, change its back cover, or put one of your own stories on it.
          </p>
        </section>

        <section className={a.section} id="versions" aria-labelledby="versions-h">
          <h2 id="versions-h" className={s.heading}>
            Versions
          </h2>
          <p className={a.lede}>Stories you begin from now read the version you published last, and a story already begun keeps the one it began with.</p>
          {versions.length ? (
            <>
              <ul className={a.versions}>
                {versions.map((v) => (
                  <li key={v.seq}>
                    <div>
                      <b>{v.label}</b>
                      <span className={a.meta}>
                        Published {versionDate.format(v.at)}
                        {v.inUse ? " · the one new stories read" : ""}
                      </span>
                    </div>
                    {editing && !v.inUse ? <RollBack worldId={worldId} version={v.seq} /> : null}
                  </li>
                ))}
              </ul>
              {unpublished ? <p className={a.hint}>You have changed {world.name} since {inUse ? `“${inUse.label}”` : "the version in use"}; no new story reads those changes until you publish.</p> : null}
            </>
          ) : (
            <p className={a.hint}>Nothing is published yet, so a new story reads {world.name} as it stands.</p>
          )}
          {editing ? <PublishVersion worldId={worldId} /> : null}
        </section>

        {ready.readyAt ? (
          <section className={a.after} aria-labelledby="h-ready">
            <h2 id="h-ready" className={s.heading}>
              {world.name} is ready for a story.
            </h2>
            <p>
              {plans
                ? "Its first stories are planned and their first chapters written, so a story can begin at once."
                : "Its first stories are being planned and their first chapters written; the first is ready in about 3 minutes. You can begin now and we’ll start the moment one is ready."}
            </p>
            <div className={a.actions}>
              <Link href={`/w/${slug}`} className={a.button}>
                Begin a story in it
              </Link>
              <Link href={base} className={a.link}>
                Back to your world
              </Link>
            </div>
            {editing ? <TakeOffShelf worldId={worldId} name={world.name} /> : null}
            <p className={a.hint}>{versions.length ? "A correction reaches new stories when you publish a version." : "A correction reaches stories planned after it."}</p>
          </section>
        ) : (
          <section className={a.press} aria-labelledby="press-h">
            <div>
              <h2 id="press-h" className={s.heading} style={{ marginBottom: "0.75rem" }} tabIndex={-1}>
                When you mark it ready
              </h2>
              <ul>
                <li>{world.name} appears among the worlds you can begin a story in.</li>
                <li>We plan its first stories ahead and write their first chapters, so the first one can start without a wait: about 3 minutes.</li>
                <li>You can keep correcting it. {versions.length ? "A correction reaches new stories when you publish a version." : "A correction reaches stories planned after it."}</li>
              </ul>
            </div>
            {editing ? <MarkReady worldId={worldId} name={world.name} missing={missing} /> : null}
          </section>
        )}
      </main>
    </>
  );
}

function openingCaption(opening: TestOpening) {
  if (opening.from === "story") {
    return `From the opening of a test story written in this world${opening.at ? ` on ${dateFormat.format(opening.at)}` : ""}.`;
  }
  return `From ${opening.title}. No test story has been written in this world yet.`;
}

/** The checklist line for search engines: what is chosen, or what keeps the choice from being made. */
function listingNow(search: DiscoveryConsent, blocks: ListingBlock[]): string {
  if (search.current) return "You let search engines list this world’s sample stories.";
  if (search.listed) return "Your choice no longer holds. Choose again below.";
  if (blocks.length) return `Cannot be listed yet: ${blocks.map((b) => LISTING_BLOCKS[b].short).join(", ")}.`;
  return "Search engines do not list this world’s sample stories.";
}
