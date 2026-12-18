import { requireSuperadmin } from "@/src/auth/access";
import {
  PAYERS,
  PERIODS,
  parsePayer,
  parsePeriod,
  spendReport,
  utilityName,
  type Bounds,
  type MonthlyCap,
  type Payer,
  type Period,
} from "@/src/admin/spend";
import { viewerDb } from "@/src/viewer/queries";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import a from "../../worlds/author.module.css";
import { Masthead } from "../../worlds/room";
import s from "../admin.module.css";

export const metadata: Metadata = { title: "Model spend" };

type Props = { searchParams: Promise<{ period?: string | string[]; payer?: string | string[] }> };

const PERIOD_WORDS: Record<Period, string> = { today: "Today", week: "Last 7 days", month: "This month", "last-month": "Last month" };
const PAYER_WORDS: Record<Payer, string> = { all: "Everyone", site: "The site’s keys", own: "Readers’ own keys" };

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const whole = new Intl.NumberFormat("en-GB");
const dayName = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const usd = (value: number) => `$${money.format(value)}`;
const share = (value: number, total: number) => (total > 0 ? `${((value / total) * 100).toFixed(1)}%` : "–");

const rangeOf = ({ from, to }: Bounds) => {
  const first = dayName.format(from);
  const last = dayName.format(new Date(to.getTime() - 1));
  return first === last ? first : `${first} to ${last}`;
};

export default function SpendPage({ searchParams }: Props) {
  return (
    <>
      <Masthead house={{ href: "/admin", label: "Authors" }} />
      <Suspense fallback={<main className={a.page} aria-busy="true" />}>
        <Spend searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Spend({ searchParams }: Props) {
  await connection();
  await requireSuperadmin();
  const query = await searchParams;
  const period = parsePeriod(query.period);
  const payer = parsePayer(query.payer);
  const { bounds, totals, days, utilities, models, readers, payers, cap } = await spendReport(viewerDb(), period, payer, new Date());
  const paidUsd = payers.site.usd + payers.own.usd;
  const peakDay = Math.max(0, ...days.map((d) => d.usd));
  const inputTokens = models.reduce((n, m) => n + m.inputTokens, 0);
  const cachedTokens = models.reduce((n, m) => n + m.cachedTokens, 0);
  const outputTokens = models.reduce((n, m) => n + m.outputTokens, 0);
  const link = (next: { period?: Period; payer?: Payer }) => `/admin/spend?${new URLSearchParams({ period, payer, ...next })}`;

  return (
    <main className={a.page}>
      <div>
        <h1 className={a.title}>Model spend</h1>
        <p className={a.lede}>
          What the model calls cost, from the usage each one reported at our list prices. It counts what the monthly cap counts. Prompts and story text
          are never shown here.
        </p>
      </div>

      <div className={s.choose}>
        <nav aria-label="Period">
          <span>Period</span>
          {PERIODS.map((p) => (
            <Link key={p} href={link({ period: p })} aria-current={p === period ? "page" : undefined}>
              {PERIOD_WORDS[p]}
            </Link>
          ))}
        </nav>
        <nav aria-label="Paid by">
          <span>Paid by</span>
          {PAYERS.map((p) => (
            <Link key={p} href={link({ payer: p })} aria-current={p === payer ? "page" : undefined}>
              {PAYER_WORDS[p]}
            </Link>
          ))}
        </nav>
        <p className={a.hint}>UTC: {rangeOf(bounds)}.</p>
      </div>

      <section className={a.section} aria-labelledby="totals-h">
        <h2 id="totals-h" className={a.heading}>
          Totals
        </h2>
        <dl className={s.figures}>
          <div>
            <dt>Total spend</dt>
            <dd>
              {usd(totals.usd)}
              <small>Prices recorded on the calls. A call with no price counts as nothing.</small>
            </dd>
          </div>
          <div>
            <dt>Calls</dt>
            <dd>
              {whole.format(totals.calls)}
              <small>Every call in the period, failed ones too.</small>
            </dd>
          </div>
          <div>
            <dt>Failed calls</dt>
            <dd>
              {whole.format(totals.failed)}
              <small>Calls that ended in an error.</small>
            </dd>
          </div>
          <div>
            <dt>Average per successful call</dt>
            <dd>
              {totals.averageUsd === null ? "–" : usd(totals.averageUsd)}
              <small>Spend on the calls that worked, divided by how many there were.</small>
            </dd>
          </div>
          <div>
            <dt>No price recorded</dt>
            <dd>
              {whole.format(totals.unpriced)}
              <small>Should be 0. A call the provider refused has no price; any other one needs a look.</small>
            </dd>
          </div>
        </dl>
      </section>

      {cap ? <Cap cap={cap} /> : null}

      {totals.calls === 0 ? (
        <p className={a.hint}>No model calls in this period.</p>
      ) : (
        <>
          <section className={a.section} aria-labelledby="days-h">
            <h2 id="days-h" className={a.heading}>
              By day
            </h2>
            <Scroll labelledBy="days-h">
              <table className={s.ledger}>
                <caption>Each UTC day with calls in the period.</caption>
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col" className={s.num}>
                      Calls
                    </th>
                    <th scope="col" className={s.num}>
                      Spend
                    </th>
                    <th scope="col" className={s.num}>
                      Share
                    </th>
                    <th scope="col" className={s.barCell}>
                      <span className="visually-hidden">Size against the busiest day</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.day}>
                      <th scope="row">{dayName.format(new Date(`${d.day}T00:00:00Z`))}</th>
                      <td className={s.num}>{whole.format(d.calls)}</td>
                      <td className={s.num}>{usd(d.usd)}</td>
                      <td className={s.num}>{share(d.usd, totals.usd)}</td>
                      <td className={s.barCell}>
                        <span className={s.track} aria-hidden="true">
                          <i style={{ width: `${peakDay > 0 ? (d.usd / peakDay) * 100 : 0}%` }} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">All days</th>
                    <td className={s.num}>{whole.format(totals.calls)}</td>
                    <td className={s.num}>{usd(totals.usd)}</td>
                    <td className={s.num}>{share(totals.usd, totals.usd)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </Scroll>
          </section>

          <section className={a.section} aria-labelledby="utility-h">
            <h2 id="utility-h" className={a.heading}>
              By utility
            </h2>
            <Scroll labelledBy="utility-h">
              <table className={s.ledger}>
                <caption>What the calls were for. The raw stage name is under each one.</caption>
                <thead>
                  <tr>
                    <th scope="col">Utility</th>
                    <th scope="col" className={s.num}>
                      Calls
                    </th>
                    <th scope="col" className={s.num}>
                      Spend
                    </th>
                    <th scope="col" className={s.num}>
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {utilities.map((u) => (
                    <tr key={u.stage}>
                      <th scope="row">
                        {utilityName(u.stage)}
                        <small>{u.stage}</small>
                      </th>
                      <td className={s.num}>{whole.format(u.calls)}</td>
                      <td className={s.num}>{usd(u.usd)}</td>
                      <td className={s.num}>{share(u.usd, totals.usd)}</td>
                    </tr>
                  ))}
                </tbody>
                <Total label="All utilities" calls={totals.calls} amount={totals.usd} total={totals.usd} />
              </table>
            </Scroll>
          </section>

          <section className={a.section} aria-labelledby="models-h">
            <h2 id="models-h" className={a.heading}>
              By model
            </h2>
            <p className={a.hint}>Cached % is the share of input tokens read from the cache.</p>
            <Scroll labelledBy="models-h">
              <table className={`${s.ledger} ${s.wide}`}>
                <caption>Tokens as each provider reported them.</caption>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col" className={s.num}>
                      Calls
                    </th>
                    <th scope="col" className={s.num}>
                      Input tokens
                    </th>
                    <th scope="col" className={s.num}>
                      Cached input
                    </th>
                    <th scope="col" className={s.num}>
                      Cached %
                    </th>
                    <th scope="col" className={s.num}>
                      Output tokens
                    </th>
                    <th scope="col" className={s.num}>
                      Spend
                    </th>
                    <th scope="col" className={s.num}>
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => (
                    <tr key={`${m.provider}/${m.model}`}>
                      <th scope="row">
                        {m.model}
                        <small>{m.provider}</small>
                      </th>
                      <td className={s.num}>{whole.format(m.calls)}</td>
                      <td className={s.num}>{whole.format(m.inputTokens)}</td>
                      <td className={s.num}>{whole.format(m.cachedTokens)}</td>
                      <td className={s.num}>{share(m.cachedTokens, m.inputTokens)}</td>
                      <td className={s.num}>{whole.format(m.outputTokens)}</td>
                      <td className={s.num}>{usd(m.usd)}</td>
                      <td className={s.num}>{share(m.usd, totals.usd)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">All models</th>
                    <td className={s.num}>{whole.format(totals.calls)}</td>
                    <td className={s.num}>{whole.format(inputTokens)}</td>
                    <td className={s.num}>{whole.format(cachedTokens)}</td>
                    <td className={s.num}>{share(cachedTokens, inputTokens)}</td>
                    <td className={s.num}>{whole.format(outputTokens)}</td>
                    <td className={s.num}>{usd(totals.usd)}</td>
                    <td className={s.num}>{share(totals.usd, totals.usd)}</td>
                  </tr>
                </tfoot>
              </table>
            </Scroll>
          </section>

          <section className={a.section} aria-labelledby="readers-h">
            <h2 id="readers-h" className={a.heading}>
              By reader
            </h2>
            <Scroll labelledBy="readers-h">
              <table className={s.ledger}>
                <caption>The 20 readers who spent most, then everyone else together.</caption>
                <thead>
                  <tr>
                    <th scope="col">Reader</th>
                    <th scope="col" className={s.num}>
                      Calls
                    </th>
                    <th scope="col" className={s.num}>
                      Spend
                    </th>
                    <th scope="col" className={s.num}>
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {readers.shown.map((r, i) => (
                    <tr key={`${i}-${r.label}`}>
                      <th scope="row">
                        {r.label}
                        {r.email ? <small>{r.email}</small> : null}
                      </th>
                      <td className={s.num}>{whole.format(r.calls)}</td>
                      <td className={s.num}>{usd(r.usd)}</td>
                      <td className={s.num}>{share(r.usd, totals.usd)}</td>
                    </tr>
                  ))}
                  {readers.others ? (
                    <tr>
                      <th scope="row">
                        Others
                        <small>{whole.format(readers.others.readers)} more</small>
                      </th>
                      <td className={s.num}>{whole.format(readers.others.calls)}</td>
                      <td className={s.num}>{usd(readers.others.usd)}</td>
                      <td className={s.num}>{share(readers.others.usd, totals.usd)}</td>
                    </tr>
                  ) : null}
                </tbody>
                <Total label="All readers" calls={totals.calls} amount={totals.usd} total={totals.usd} />
              </table>
            </Scroll>
          </section>

          <section className={a.section} aria-labelledby="payers-h">
            <h2 id="payers-h" className={a.heading}>
              By payer
            </h2>
            <Scroll labelledBy="payers-h">
              <table className={s.ledger}>
                <caption>Whose key paid. The site’s keys count against the monthly cap; a reader’s own key pays for their own calls.</caption>
                <thead>
                  <tr>
                    <th scope="col">Paid by</th>
                    <th scope="col" className={s.num}>
                      Calls
                    </th>
                    <th scope="col" className={s.num}>
                      Spend
                    </th>
                    <th scope="col" className={s.num}>
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">
                      The site’s keys
                      <small>Counts against the monthly cap</small>
                    </th>
                    <td className={s.num}>{whole.format(payers.site.calls)}</td>
                    <td className={s.num}>{usd(payers.site.usd)}</td>
                    <td className={s.num}>{share(payers.site.usd, paidUsd)}</td>
                  </tr>
                  <tr>
                    <th scope="row">
                      Readers’ own keys
                      <small>No cap</small>
                    </th>
                    <td className={s.num}>{whole.format(payers.own.calls)}</td>
                    <td className={s.num}>{usd(payers.own.usd)}</td>
                    <td className={s.num}>{share(payers.own.usd, paidUsd)}</td>
                  </tr>
                </tbody>
                <Total label="All payers" calls={payers.site.calls + payers.own.calls} amount={paidUsd} total={paidUsd} />
              </table>
            </Scroll>
          </section>
        </>
      )}
    </main>
  );
}

function Cap({ cap }: { cap: MonthlyCap }) {
  const { capUsd, spentUsd, heldUsd, roomUsd } = cap;
  const spent = capUsd ? Math.min(spentUsd / capUsd, 1) * 100 : 0;
  const held = capUsd ? Math.min((spentUsd + heldUsd) / capUsd, 1) * 100 - spent : 0;
  return (
    <section className={a.section} aria-labelledby="cap-h">
      <h2 id="cap-h" className={a.heading}>
        The site’s monthly cap
      </h2>
      <dl className={s.figures}>
        <div>
          <dt>Cap</dt>
          <dd>
            {capUsd === null ? "None" : usd(capUsd)}
            <small>{capUsd === null ? "STORY_MONTHLY_USD is not set, so nothing is held back." : "Set by STORY_MONTHLY_USD."}</small>
          </dd>
        </div>
        <div>
          <dt>Spent this month</dt>
          <dd>
            {usd(spentUsd)}
            <small>The site’s keys only, counted as the cap counts them.</small>
          </dd>
        </div>
        <div>
          <dt>Held for work running</dt>
          <dd>
            {usd(heldUsd)}
            <small>Reserved before work starts and freed when it ends.</small>
          </dd>
        </div>
        <div>
          <dt>Room left</dt>
          <dd>
            {roomUsd === null ? "–" : usd(roomUsd)}
            <small>What the site may still spend this month.</small>
          </dd>
        </div>
      </dl>
      {capUsd ? (
        <div className={s.meter} aria-hidden="true">
          <i style={{ width: `${spent}%` }} />
          <i style={{ left: `${spent}%`, width: `${held}%` }} />
        </div>
      ) : null}
      <p className={a.hint}>Calls with no price count at their worst case here, as the cap counts them.</p>
    </section>
  );
}

function Scroll({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <div className={s.scroll} role="region" aria-labelledby={labelledBy} tabIndex={0}>
      {children}
    </div>
  );
}

function Total({ label, calls, amount, total }: { label: string; calls: number; amount: number; total: number }) {
  return (
    <tfoot>
      <tr>
        <th scope="row">{label}</th>
        <td className={s.num}>{whole.format(calls)}</td>
        <td className={s.num}>{usd(amount)}</td>
        <td className={s.num}>{share(amount, total)}</td>
      </tr>
    </tfoot>
  );
}
