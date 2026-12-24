import { requireSuperadmin } from "@/src/auth/access";
import { listAuthors } from "@/src/auth/grant";
import { listInvites } from "@/src/auth/invites";
import {
  openingEstimateUsd,
  roughUsd,
  siteDefaultModels,
  siteWorldEstimateUsd,
  storyEstimateUsd,
} from "@/src/llm/estimate";
import { viewerDb } from "@/src/viewer/queries";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import a from "../worlds/author.module.css";
import { Masthead } from "../worlds/room";
import { demote, revoke, setSiteKeys } from "./actions";
import s from "./admin.module.css";
import { InviteForm, PromoteForm } from "./forms";

export const metadata: Metadata = { title: "Authors and invitations" };

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const STATUS_WORDS = {
  pending: "Waiting",
  used: "Used",
  expired: "Expired",
  revoked: "Withdrawn",
} as const;

export default function AdminPage() {
  return (
    <>
      <Masthead house={{ href: "/admin", label: "Authors" }} />
      <Suspense fallback={<main id="main" className={a.page} aria-busy="true" />}>
        <Admin />
      </Suspense>
    </>
  );
}

async function Admin() {
  await connection();
  await requireSuperadmin();
  const db = viewerDb();
  const [invites, authors] = await Promise.all([
    listInvites(db),
    listAuthors(db),
  ]);
  const models = siteDefaultModels();
  const costs = [
    ["A short story, read through", storyEstimateUsd(models)],
    ["A story ready to begin", openingEstimateUsd(models)],
    ["A world from the measured novel", siteWorldEstimateUsd()],
  ] as const;

  return (
    <main id="main" className={a.page}>
      <div>
        <h1 className={a.title}>Authors and invitations</h1>
        <p className={a.lede}>
          Everyone who signs up is a reader. An author can bring in a book and
          build a world; only you make one, here. Nothing is emailed: you send
          the link yourself.
        </p>
      </div>

      <section className={a.section} aria-labelledby="cost-h">
        <h2 id="cost-h" className={a.heading}>
          What the site’s models cost
        </h2>
        <table className={s.table}>
          <tbody>
            {costs.map(([label, usd]) =>
              usd === null ? null : (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{roughUsd(usd)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        <p className={a.hint}>
          Uncached list prices on the models the site pays for. A real run is
          often less, because repeated prompt text is cached.
        </p>
      </section>

      <section className={a.section} aria-labelledby="invite-h">
        <h2 id="invite-h" className={a.heading}>
          Invite an author
        </h2>
        <p className={a.hint}>
          The link works once, only for this address, and lasts seven days.
          Someone new makes an account through it; a reader signs in and
          accepts.
        </p>
        <InviteForm />
      </section>

      <section className={a.section} aria-labelledby="invites-h">
        <h2 id="invites-h" className={a.heading}>
          Invitations
        </h2>
        {invites.length ? (
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Address</th>
                <th scope="col">State</th>
                <th scope="col">Sent</th>
                <th scope="col">Until</th>
                <th scope="col">
                  <span className="visually-hidden">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invites.map((invite) => (
                <tr key={invite.id}>
                  <td className={s.address} data-label="Address">{invite.email}</td>
                  <td data-label="State">
                    <span className={s.status} data-status={invite.status}>
                      {STATUS_WORDS[invite.status]}
                    </span>
                  </td>
                  <td data-label="Sent">{day.format(invite.created_at)}</td>
                  <td data-label="Until">
                    {invite.status === "used" && invite.used_at
                      ? `Used ${day.format(invite.used_at)}`
                      : invite.status === "revoked" && invite.revoked_at
                        ? `Withdrawn ${day.format(invite.revoked_at)}`
                        : day.format(invite.expires_at)}
                  </td>
                  <td data-label="Actions">
                    {invite.status === "pending" ? (
                      <form action={revoke}>
                        <input type="hidden" name="id" value={invite.id} />
                        <button
                          type="submit"
                          className={s.quiet}
                          aria-label={`Withdraw the invitation for ${invite.email}`}
                        >
                          Withdraw
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={a.hint}>No invitations yet.</p>
        )}
      </section>

      <section className={a.section} aria-labelledby="authors-h">
        <h2 id="authors-h" className={a.heading}>
          Authors
        </h2>
        {authors.length ? (
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Author</th>
                <th scope="col">Builds on</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {authors.map((author) => (
                <tr key={author.id}>
                  <td className={s.address} data-label="Author">
                    <b>{author.name}</b>{" "}
                    <span className={a.meta}>{author.email}</span>
                  </td>
                  <td data-label="Builds on">
                    {author.site_keys ? "The site’s keys" : "Their own key"}
                  </td>
                  <td data-label="Actions">
                    <span className={s.actions}>
                      <form action={setSiteKeys}>
                        <input type="hidden" name="id" value={author.id} />
                        <input
                          type="hidden"
                          name="on"
                          value={author.site_keys ? "no" : "yes"}
                        />
                        <button type="submit" className={s.quiet}>
                          {author.site_keys
                            ? "Use their own key"
                            : "Allow the site’s keys"}
                          <span className="visually-hidden">
                            {" "}
                            for {author.email}
                          </span>
                        </button>
                      </form>
                      <form action={demote}>
                        <input type="hidden" name="id" value={author.id} />
                        <button type="submit" className={s.quiet}>
                          Make a reader
                          <span className="visually-hidden">
                            : {author.email}
                          </span>
                        </button>
                      </form>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={a.hint}>
            No authors yet. You build on the site’s keys yourself.
          </p>
        )}
        <p className={a.hint}>
          A reader again keeps their worlds, but they are closed to editing and
          the author side is gone for them.
        </p>
      </section>

      <section className={a.section} aria-labelledby="promote-h">
        <h2 id="promote-h" className={a.heading}>
          Promote a reader
        </h2>
        <p className={a.hint}>For someone who already has an account.</p>
        <PromoteForm />
      </section>

      <p className={a.hint}>
        <Link href="/admin/reports" className={a.link}>
          Reports and takedowns
        </Link>
      </p>

      <p className={a.hint}>
        <Link href="/admin/spend" className={a.link}>
          Model spend
        </Link>
      </p>

      <p className={a.hint}>
        <Link href="/worlds" className={a.link}>
          All worlds
        </Link>
      </p>
    </main>
  );
}
