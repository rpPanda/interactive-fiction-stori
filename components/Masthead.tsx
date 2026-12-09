import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AccountMenu } from "./AccountMenu";
import styles from "./Masthead.module.css";

type Props = {
  children?: ReactNode;
  aside?: ReactNode;
  band?: CSSProperties; // a title's band colours, printed as a rule across the top
  account?: boolean; // the sign-in link or the reader's name, at the right; off on the sign-in pages
};

export function Masthead({ children, aside, band, account = true }: Props) {
  return (
    <header className={styles.masthead} style={band} data-band={band ? "" : undefined}>
      <Link href="/" className={styles.logo}>
        <Image src="/logo.svg" alt="Edition of One, tonight’s titles" width={159} height={22} unoptimized priority />
      </Link>
      {children ? <div className={styles.middle}>{children}</div> : null}
      {aside || account ? (
        <div className={styles.aside}>
          {aside}
          {account ? <AccountMenu /> : null}
        </div>
      ) : null}
    </header>
  );
}
