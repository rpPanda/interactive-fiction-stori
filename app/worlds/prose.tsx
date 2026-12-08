import { Fragment } from "react";

/** Source text with its _underscore_ italics shown as italics. */
export function Prose({ text }: { text: string }) {
  return text.split(/_([^_]+)_/).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : <Fragment key={i}>{part}</Fragment>));
}
