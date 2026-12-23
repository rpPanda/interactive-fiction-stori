import Link from "next/link";
import type { Genre, Length } from "@/lib/catalogue";
import type { ShelfFilterState } from "@/lib/shelf-filter";
import styles from "./Shelf.module.css";

type Option<T extends string = string> = { value: T; label: string };

type Props = {
  filters: ShelfFilterState;
  genres: Option<Genre>[];
  lengths: Option<Length>[];
  worlds: Option[];
  resultCount: number;
};

export function ShelfFilters({ filters, genres, lengths, worlds, resultCount }: Props) {
  return (
    <div className={styles.filters}>
      <form className={styles.filterForm} action="/" method="get" aria-label="Filter tonight’s titles">
        <label className={styles.filterField}>
          <span className={styles.filterLabel}>Search titles and worlds</span>
          <input type="search" name="q" maxLength={100} defaultValue={filters.q} />
        </label>
        <label className={styles.filterField}>
          <span className={styles.filterLabel}>Genre</span>
          <select name="genre" defaultValue={filters.genre}>
            <option value="">All genres</option>
            {genres.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.filterField}>
          <span className={styles.filterLabel}>Length</span>
          <select name="length" defaultValue={filters.length}>
            <option value="">All lengths</option>
            {lengths.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.filterField}>
          <span className={styles.filterLabel}>World</span>
          <select name="world" defaultValue={filters.world}>
            <option value="">All worlds</option>
            {worlds.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.filterActions}>
          <button className="button" type="submit">
            Apply
          </button>
          <Link className="textlink" href="/">
            {resultCount === 0 ? "Clear the filters" : "Clear"}
          </Link>
        </div>
      </form>
      <p className={styles.filterCount} aria-live="polite">
        {resultCount} {resultCount === 1 ? "title" : "titles"}
      </p>
      {resultCount === 0 ? <p className={styles.filterEmpty}>No titles match these filters.</p> : null}
    </div>
  );
}
