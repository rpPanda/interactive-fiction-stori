import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { GENRES, type Genre } from "@/lib/catalogue";
import { canDrawEditionCard, drawable } from "@/lib/drawable";
import { authorizeStoryOwner } from "@/src/auth/access";
import { COVER_FALLBACK_PNG } from "@/src/story/cover-fallback";
import { storyDb } from "@/src/story/service";
import { pictureOf, sharedSample } from "@/src/story/share";
import { loadStoryOperations } from "@/src/story/store";
import type { Title } from "@/src/story/titles";

// A title's cover for a shared link: 1200 × 630, the book at its own ratio (1 : 1.55) with its title and world printed beside it.
// Only a title a visitor with no account may sample has one (sharedSample). An edition card is the sole private variant: its story
// id is checked against the signed-in owner before the title, world, number or date is drawn. Nothing is cached.
const NO_STORE = { "cache-control": "no-store" };
const PRIVATE_NO_STORE = { "cache-control": "private, no-store" };

const missing = () => new Response("Not found", { status: 404, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8" } });
const png = (bytes: BodyInit) => new Response(bytes, { headers: { ...NO_STORE, "content-type": "image/png" } });
const privateMissing = () => new Response("Not found", { status: 404, headers: { ...PRIVATE_NO_STORE, "content-type": "text/plain; charset=utf-8" } });
const privatePng = (bytes: BodyInit) => new Response(bytes, { headers: { ...PRIVATE_NO_STORE, "content-type": "image/png" } });

const FINISHED_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function editionDetails(url: URL): { number: number; finishedOn: string } | null {
  const rawNumber = url.searchParams.get("number");
  const rawDate = url.searchParams.get("finished");
  if (!rawNumber || !/^\d{1,7}$/.test(rawNumber) || !rawDate || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return null;
  const number = Number(rawNumber);
  const date = new Date(`${rawDate}T00:00:00.000Z`);
  if (number < 1 || number > 1_000_000 || !Number.isInteger(number) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== rawDate) return null;
  return { number, finishedOn: FINISHED_DATE.format(date) };
}

export async function GET(request: Request, { params }: RouteContext<"/t/[slug]/cover.png">) {
  await connection();
  const slug = (await params).slug;
  const url = new URL(request.url);
  if (url.searchParams.has("edition")) {
    const storyId = url.searchParams.get("edition");
    const details = editionDetails(url);
    if (!storyId || !details) return privateMissing();
    const owner = await authorizeStoryOwner(storyId);
    if (!owner.ok) return privateMissing();
    const db = storyDb();
    const start = (await loadStoryOperations(db, storyId)).find((operation) => operation.body.kind === "story.start")?.body;
    if (!start || start.kind !== "story.start") return privateMissing();
    const band = BAND[start.plan.genre.id as Genre];
    if (!band || !canDrawEditionCard(start.plan.title, owner.story.world.name, start.plan.genre.id)) return privateMissing();
    const title = drawable(start.plan.title, 120);
    const world = drawable(owner.story.world.name, 120);
    const card = await drawEditionCard({ title, world, number: details.number, finishedOn: details.finishedOn, band: band.band, ink: band.ink });
    return card
      ? privatePng(card)
      : new Response("The edition card could not be drawn.", { status: 500, headers: { ...PRIVATE_NO_STORE, "content-type": "text/plain; charset=utf-8" } });
  }
  const db = storyDb();
  const title = await sharedSample(db, slug);
  if (!title) return missing();
  const drawn = await draw(title, await pictureOf(db, title));
  if (drawn) return png(drawn);
  console.error(`cover of ${slug}: drawing failed, sent the static cover`);
  return png(COVER_FALLBACK_PNG);
}

export const HEAD = GET;

async function drawEditionCard(card: { title: string; world: string; number: number; finishedOn: string; band: string; ink: string }): Promise<ArrayBuffer | null> {
  try {
    return await new ImageResponse(<EditionCard {...card} />, { width: 1200, height: 630 }).arrayBuffer();
  } catch {
    return null;
  }
}

/** The cover as PNG bytes. A picture that will not draw is replaced by the type-only cover; null when that will not draw either. */
async function draw(title: Title, picture: Uint8Array | null): Promise<ArrayBuffer | null> {
  try {
    return await new ImageResponse(<Sheet title={title} picture={picture} />, { width: 1200, height: 630 }).arrayBuffer();
  } catch {
    return picture ? draw(title, null) : null;
  }
}

const GREYBOARD = "#c6c8c3";
const INK = "#111111";
const INK_2 = "#363833";

// The genre bands of app/globals.css, in hex: an image cannot read a page's variables.
const BAND: Record<Genre, { band: string; ink: string }> = {
  mystery: { band: "#f2b705", ink: "#111111" },
  romance: { band: "#b3123a", ink: "#ffffff" },
  adventure: { band: "#2337c6", ink: "#ffffff" },
};

function Sheet({ title: t, picture }: { title: Title; picture: Uint8Array | null }) {
  const { band, ink } = BAND[t.genre];
  const title = drawable(t.title, 120) || "A sample from ifstori";
  const world = drawable(t.world.name, 120);
  const hook = drawable(t.hook, 160);
  const question = drawable(t.question, 160) || title;
  const src = picture ? `data:image/webp;base64,${Buffer.from(picture).toString("base64")}` : null;
  const size = title.length <= 18 ? 92 : title.length <= 36 ? 72 : 56;
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", gap: 80, padding: "0 80px", background: GREYBOARD, color: INK }}>
      <div style={{ display: "flex", flexDirection: "column", flex: "none", width: 330, height: 512, background: band, color: ink }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, height: 61, padding: "0 22px" }}>
          <Mark color={ink} height={28} />
          <div style={{ display: "flex", fontSize: 20, fontWeight: 800 }}>ifstori</div>
        </div>
        <div style={{ display: "flex", flex: 1, overflow: "hidden", background: src ? undefined : INK }}>
          {src ? (
            <div style={{ display: "flex", width: 330, height: 336, backgroundImage: `url(${src})`, backgroundSize: "cover", backgroundPosition: "center" }} />
          ) : (
            <div style={{ display: "flex", padding: 22, fontSize: 40, fontWeight: 800, lineHeight: 0.94, color: band }}>{question}</div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "18px 22px 22px" }}>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 800, lineHeight: 1 }}>{title}</div>
          {hook ? <div style={{ display: "flex", marginTop: 8, fontSize: 16, lineHeight: 1.3 }}>{hook}</div> : null}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, height: 512 }}>
        <div style={{ display: "flex", fontSize: 26, color: INK_2 }}>{GENRES[t.genre].label}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: size, fontWeight: 800, lineHeight: 1.02 }}>{title}</div>
          {world ? <div style={{ display: "flex", marginTop: 28, fontSize: 36 }}>{`Set in ${world}`}</div> : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Mark color={INK} height={36} />
          <div style={{ display: "flex", fontSize: 36, fontWeight: 800 }}>ifstori</div>
        </div>
      </div>
    </div>
  );
}

function EditionCard({ title, world, number, finishedOn, band, ink }: { title: string; world: string; number: number; finishedOn: string; band: string; ink: string }) {
  const titleSize = title.length <= 18 ? 92 : title.length <= 36 ? 72 : 56;
  const coverTitleSize = title.length <= 18 ? 38 : title.length <= 36 ? 30 : 24;
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", gap: 80, padding: "0 80px", background: GREYBOARD, color: INK }}>
      <div style={{ display: "flex", flexDirection: "column", flex: "none", width: 330, height: 512, background: band, color: ink }}>
        <div style={{ display: "flex", alignItems: "center", height: 61, padding: "0 22px" }}>
          <Mark color={ink} height={28} />
        </div>
        <div style={{ display: "flex", flex: 1, background: INK }} />
        <div style={{ display: "flex", padding: "18px 22px 22px" }}>
          <div style={{ display: "flex", fontSize: coverTitleSize, fontWeight: 800, lineHeight: 1 }}>{title}</div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, height: 512 }}>
        <div style={{ display: "flex", fontSize: 26, color: INK_2 }}>{`Edition of One · No. ${String(number).padStart(4, "0")}`}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: titleSize, fontWeight: 800, lineHeight: 1.02 }}>{title}</div>
          <div style={{ display: "flex", marginTop: 28, fontSize: 36 }}>{`Set in ${world}`}</div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: INK_2 }}>{`Finished ${finishedOn}`}</div>
      </div>
    </div>
  );
}

/** The bookends mark (components/Mark.tsx), drawn in place. */
function Mark({ color, height }: { color: string; height: number }) {
  return (
    <svg width={height * 0.82} height={height} viewBox="0 0 82 100">
      <path fill={color} d="M6,4h14v14h-14z M6,24h14v76h-14z M62,4h14v14h-14z M62,24h14v76h-14z M26,53.50h30v11h-30z M26,70.50h30v29.50h-30z" />
    </svg>
  );
}
