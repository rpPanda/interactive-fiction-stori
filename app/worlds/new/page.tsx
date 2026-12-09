import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { editingEnabled } from "@/src/world/edits";
import { BringInForm } from "../book-forms";
import { Masthead } from "../room";
import a from "../author.module.css";

export const metadata: Metadata = { title: "Bring in your book" };

export default function BringInPage() {
  return (
    <Suspense
      fallback={
        <>
          <Masthead yourWorlds />
          <main className={a.page} />
        </>
      }
    >
      <BringIn />
    </Suspense>
  );
}

async function BringIn() {
  // Read per request: the switch is the server's environment when it starts, not when it was built.
  await connection();
  if (!editingEnabled()) notFound();
  return (
    <>
      <Masthead yourWorlds />
      <main className={`${a.page} ${a.narrow}`}>
        <div className={a.intro}>
          <h1 className={a.title}>Bring in your book</h1>
          <p className={a.lede}>Choose the file, tell us whose it is, and we’ll show you how we’ve divided it into chapters. Nothing is read or spent until you’ve checked that.</p>
        </div>
        <BringInForm />
      </main>
    </>
  );
}
