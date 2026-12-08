import { Fragment } from "react";
import { splitByPattern } from "@/src/viewer/highlight";

function Italics({ text }: { text: string }) {
  return text.split(/_([^_]+)_/).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : <Fragment key={i}>{part}</Fragment>));
}

/** Source text with its _underscore_ italics shown as italics, and an entity's names marked when a pattern is given. */
export function Prose({ text, names = null }: { text: string; names?: RegExp | null }) {
  return splitByPattern(text, names).map((part, i) =>
    part.match ? (
      <mark key={i}>
        <Italics text={part.text} />
      </mark>
    ) : (
      <Italics key={i} text={part.text} />
    ),
  );
}
