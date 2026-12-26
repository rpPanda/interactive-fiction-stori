import Image from "next/image";
import type { Cloth } from "@/lib/cloth";
import { bandStyle } from "./Cover";
import styles from "./WorldPicture.module.css";

/** A world seen at once: one of its pictures or, while it has none, a line from one of its stories on its cloth. It fills what holds it. */
export function WorldPicture({ picture, line, cloth, slug, sizes, priority }: { picture: { src: string; alt: string } | null; line: string | null; cloth: Cloth; slug: string; sizes: string; priority?: boolean }) {
  if (picture)
    return (
      <div className={styles.picture}>
        <Image src={picture.src} alt={picture.alt} fill sizes={sizes} priority={priority} unoptimized />
      </div>
    );
  return <div className={styles.cloth} style={bandStyle({ slug, genre: "mystery", cloth }, true)}>{line ? <blockquote>{line}</blockquote> : null}</div>;
}
