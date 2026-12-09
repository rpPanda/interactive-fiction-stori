import type { Metadata } from "next";
import { editingEnabled } from "@/src/world/edits";
import { BringInForm } from "../book-forms";
import { Masthead } from "../room";
import a from "../author.module.css";

export const metadata: Metadata = { title: "Bring in your book" };

export default function BringInPage() {
  const editing = editingEnabled();
  return (
    <>
      <Masthead />
      <main className={`${a.page} ${a.narrow}`}>
        <div className={a.intro}>
          <h1 className={a.title}>Bring in your book</h1>
          <p className={a.lede}>Choose the file, tell us whose it is, and we’ll show you how we’ve divided it into chapters. Nothing is read or spent until you’ve checked that.</p>
        </div>
        {editing ? <BringInForm /> : <p className={a.meta}>Editing is switched off on this server, so a book can’t be brought in here.</p>}
      </main>
    </>
  );
}
