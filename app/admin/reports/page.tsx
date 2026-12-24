import { requireSuperadmin } from "@/src/auth/access";
import { openReports, takenDownWorlds } from "@/src/publishing/moderation";
import { REPORT_LABEL, type ReportReason } from "@/src/publishing/visibility";
import { viewerDb } from "@/src/viewer/queries";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import a from "../../worlds/author.module.css";
import { Masthead } from "../../worlds/room";
import s from "../admin.module.css";
import { bringBackWorld, dismiss } from "./actions";
import { ModerateButton, TakeDownForm } from "./forms";

export const metadata: Metadata = { title: "Reports and takedowns" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function ReportsPage() {
  return (
    <>
      <Masthead house={{ href: "/admin", label: "Authors" }} />
      <Suspense fallback={<main id="main" className={a.page} aria-busy="true" />}>
        <Reports />
      </Suspense>
    </>
  );
}

async function Reports() {
  await connection();
  await requireSuperadmin();
  const db = viewerDb();
  const [reports, down] = await Promise.all([openReports(db), takenDownWorlds(db)]);

  return (
    <main id="main" className={a.page}>
      <div>
        <h1 className={a.title}>Reports and takedowns</h1>
        <p className={a.lede}>
          Reports from readers about shared worlds and editions. Taking a world down closes it to readers at once and settles its open reports; nothing is deleted, and the
          stories in it stay as they are. Each action is recorded against your account.
        </p>
      </div>

      <section className={a.section} aria-labelledby="open-h">
        <h2 id="open-h" className={a.heading}>
          Open reports
        </h2>
        {reports.length ? (
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">About</th>
                <th scope="col">Reason</th>
                <th scope="col">Note</th>
                <th scope="col">Reported</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => {
                const isEdition = report.world_id === null;
                const worldName = report.world_name ?? report.story_world_name ?? "a world";
                const worldDown = Boolean(report.world_removed_at ?? report.story_world_removed_at);
                const reason = REPORT_LABEL[report.reason as ReportReason] ?? report.reason;
                return (
                  <tr key={report.id}>
                    <td data-label="About">
                      <b>{isEdition ? "An edition" : "A world"}</b>
                      <span className={a.meta}> in {worldName}</span>
                      {isEdition && report.public_id ? (
                        <span className={a.meta}>
                          {" "}
                          <Link href={`/e/${report.public_id}`} className={a.link}>
                            open it
                          </Link>
                        </span>
                      ) : null}
                      {worldDown ? <span className={a.meta}>, world taken down</span> : null}
                    </td>
                    <td data-label="Reason">{reason}</td>
                    <td className={s.address} data-label="Note">{report.note ?? ""}</td>
                    <td data-label="Reported">{day.format(report.created_at)}</td>
                    <td data-label="Actions">
                      {!worldDown ? <TakeDownForm id={report.id} worldName={worldName} /> : null}
                      <ModerateButton id={report.id} label="Dismiss" action={dismiss} hint={`report on ${worldName}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={a.hint}>No open reports.</p>
        )}
      </section>

      <section className={a.section} aria-labelledby="down-h">
        <h2 id="down-h" className={a.heading}>
          Taken down
        </h2>
        {down.length ? (
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">World</th>
                <th scope="col">Taken down</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {down.map((world) => (
                <tr key={world.id}>
                  <td className={s.address} data-label="World">{world.name}</td>
                  <td data-label="Taken down">{world.removed_at ? day.format(world.removed_at) : ""}</td>
                  <td data-label="Actions">
                    <BringBack id={world.id} name={world.name} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={a.hint}>No world is taken down.</p>
        )}
      </section>
    </main>
  );
}

function BringBack({ id, name }: { id: string; name: string }) {
  return <ModerateButton id={id} label="Bring it back" action={bringBackWorld} hint={name} />;
}
