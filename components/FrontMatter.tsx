import type { ReactNode } from "react";
import type { Title } from "@/lib/catalogue";
import { bandStyle } from "./Cover";
import { Masthead } from "./Masthead";
import styles from "./FrontMatter.module.css";

/** A page of front matter: a running head with the book's title, then one column. */
export function FrontMatter({
  title,
  section,
  children,
  wide = false,
}: {
  title: Title;
  section: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <>
      <Masthead band={bandStyle(title)}>
        <span className={styles.runningTitle}>{title.title}</span>
        <span>{section}</span>
      </Masthead>
      <main id="main" className={wide ? styles.wide : styles.column} style={bandStyle(title)}>
        {children}
      </main>
    </>
  );
}
