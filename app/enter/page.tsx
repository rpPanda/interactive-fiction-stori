import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { gatePassphrase, nextPath } from "@/src/gate";
import { EnterForm } from "./enter-form";
import styles from "./enter.module.css";

export const metadata: Metadata = { title: "Enter", robots: { index: false } };

export default function EnterPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  return (
    <main className={styles.page}>
      <Image src="/logo.svg" alt="Edition of One" width={159} height={22} unoptimized priority className={styles.logo} />
      <Suspense>
        <Enter searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Enter({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  // Read per request: the passphrase is the server's environment when it starts, not when it was built.
  await connection();
  if (!gatePassphrase()) notFound();
  const { next } = await searchParams;
  return (
    <>
      <h1 className={styles.title}>This edition is private for now</h1>
      <p className={styles.lede}>It isn’t open to everyone yet. If you were given the passphrase, enter it to read.</p>
      <EnterForm next={nextPath(Array.isArray(next) ? next[0] : next)} />
    </>
  );
}
