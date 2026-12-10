// Citations the builder's reviewed material may carry (Engine I): a quote a model gives is looked for, word for word, in the
// book's own paragraphs, by code, and kept as the address of the paragraph that holds it. A quote that is not in the book
// gives no citation, whoever vouches for it.
import type { Db } from "@/src/db";
import { foldForQuote, QUOTE_MIN } from "@/src/builder/extract/check";
import { QUOTE_MAX } from "@/src/world/operations";

export interface BookParagraph {
  address: string;
  text: string;
}

/** The world's paragraphs in book order. */
export async function loadParagraphs(db: Db, worldId: string): Promise<BookParagraph[]> {
  const rows = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.address", "block.text"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  return rows.flatMap((r) => (r.address ? [{ address: r.address, text: r.text }] : []));
}

/** The pieces of a quote (an ellipsis leaves words out), folded like the book's text. */
const piecesOf = (quote: string) =>
  quote
    .split(/\.{3}|\u2026/)
    .map(foldForQuote)
    .filter(Boolean);

/** Paragraphs folded once, to look quotes up in. */
export class Book {
  private readonly folded: string[];

  constructor(readonly paragraphs: BookParagraph[]) {
    this.folded = paragraphs.map((p) => ` ${foldForQuote(p.text)} `);
  }

  /** The address of the paragraph that holds the quote, its pieces in order at word boundaries; an error in words when none does. */
  find(quote: string): { address: string } | { error: string } {
    if (quote.trim().length > QUOTE_MAX) return { error: `the quote is longer than ${QUOTE_MAX} characters` };
    const pieces = piecesOf(quote);
    if (pieces.join("").replace(/ /g, "").length < QUOTE_MIN) return { error: "the quote is too short to check" };
    for (const [i, text] of this.folded.entries()) {
      let from = 0;
      const all = pieces.every((piece) => {
        const at = text.indexOf(` ${piece} `, from);
        if (at < 0) return false;
        from = at + piece.length + 1;
        return true;
      });
      if (all) return { address: this.paragraphs[i].address };
    }
    return { error: "the quote is not in the book" };
  }

  /** The addresses of the paragraphs that hold the quotes, each once in the order met, and the quotes that no paragraph holds. */
  cite(quotes: string[]): { addresses: string[]; refused: string[] } {
    const addresses: string[] = [];
    const refused: string[] = [];
    for (const quote of quotes) {
      const found = this.find(quote);
      if ("error" in found) refused.push(quote);
      else if (!addresses.includes(found.address)) addresses.push(found.address);
    }
    return { addresses, refused };
  }
}
