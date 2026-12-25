import Link from "next/link";
import type { Genre, Length } from "@/lib/catalogue";
import {
  activeFilterCount,
  shelfFilterHref,
  TAG_GROUP_DEFINITIONS,
  type ShelfFilterState,
  type TagGroup,
} from "@/lib/shelf-filter";
import styles from "./Shelf.module.css";

type Option<T extends string = string> = { value: T; label: string };
type TagOption = { value: string; count: number };
type TagOptions = {
  kinds: { heading: string; options: TagOption[] }[];
  kindSearchable: boolean;
  groups: { key: TagGroup; label: string; options: TagOption[]; singleChoice: boolean; searchable: boolean }[];
  notices: TagOption[];
};

type Props = {
  filters: ShelfFilterState;
  genres: Option<Genre>[];
  lengths: Option<Length>[];
  worlds: Option[];
  tagOptions: TagOptions;
  resultCount: number;
};

function optionLabel({ value, count }: TagOption) {
  return `${value} (${count})`;
}

function FilterChip({ label, href }: { label: string; href: string }) {
  return (
    <Link className={styles.filterChip} href={href} aria-label={`Remove ${label} filter`}>
      <span>{label}</span>
      <span className={styles.removeChip}>Remove</span>
    </Link>
  );
}

export function ShelfFilters({ filters, genres, lengths, worlds, tagOptions, resultCount }: Props) {
  const active = activeFilterCount(filters);
  const chips: { label: string; href: string }[] = [];
  if (filters.q) chips.push({ label: `Search: ${filters.q}`, href: shelfFilterHref(filters, { field: "q" }) });
  if (filters.genre) {
    const label = genres.find((option) => option.value === filters.genre)?.label ?? filters.genre;
    chips.push({ label: `Genre: ${label}`, href: shelfFilterHref(filters, { field: "genre" }) });
  }
  if (filters.length) {
    const label = lengths.find((option) => option.value === filters.length)?.label ?? filters.length;
    chips.push({ label: `Length: ${label}`, href: shelfFilterHref(filters, { field: "length" }) });
  }
  if (filters.world) {
    const label = worlds.find((option) => option.value === filters.world)?.label ?? filters.world;
    chips.push({ label: `World: ${label}`, href: shelfFilterHref(filters, { field: "world" }) });
  }
  for (const value of filters.tags.kind ?? []) {
    chips.push({ label: `Kind: ${value}`, href: shelfFilterHref(filters, { tag: "kind", value }) });
  }
  for (const { key, label } of TAG_GROUP_DEFINITIONS) {
    for (const value of filters.tags[key] ?? []) {
      chips.push({ label: `${label}: ${value}`, href: shelfFilterHref(filters, { tag: key, value }) });
    }
  }
  for (const value of filters.tags.notices ?? []) {
    chips.push({ label: `Without: ${value}`, href: shelfFilterHref(filters, { tag: "notices", value }) });
  }

  const hasTags = tagOptions.kinds.length > 0 || tagOptions.groups.length > 0 || tagOptions.notices.length > 0;

  return (
    <div className={styles.filters}>
      <form key={JSON.stringify(filters)} className={styles.filterForm} action="/" method="get" aria-label="Filter tonight’s titles">
        <input type="hidden" name="find" value="1" />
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

        {hasTags ? (
          <details className={styles.tagDisclosure}>
            <summary>Filters ({active})</summary>
            <div className={styles.tagPanel}>
              {tagOptions.kinds.length ? (
                <fieldset className={styles.tagGroup}>
                  <legend>Kind</legend>
                  {tagOptions.kindSearchable ? (
                    <label className={styles.filterField}>
                      <span className={styles.filterLabel}>Search kind tags</span>
                      <input type="search" name="search_kind" maxLength={80} defaultValue={filters.tagSearch.kind ?? ""} />
                    </label>
                  ) : null}
                  <TagChoices
                    name="kind"
                    options={tagOptions.kinds.flatMap(({ heading, options }) => options.map((option) => ({ ...option, heading })))}
                    selected={filters.tags.kind ?? []}
                    limit={8}
                    kindHeadings
                  />
                </fieldset>
              ) : null}

              {tagOptions.groups.map(({ key, label, options, singleChoice, searchable }) => (
                <fieldset className={styles.tagGroup} key={key}>
                  <legend>{label}</legend>
                  {searchable ? (
                    <label className={styles.filterField}>
                      <span className={styles.filterLabel}>Search {label.toLowerCase()} tags</span>
                      <input type="search" name={`search_${key}`} maxLength={80} defaultValue={filters.tagSearch[key] ?? ""} />
                    </label>
                  ) : null}
                  {key === "moods" || key === "themes" ? (
                    <label className={styles.filterMatch}>
                      <span>Match</span>
                      <select name={key === "moods" ? "moodMatch" : "themeMatch"} defaultValue={key === "moods" ? filters.moodMatch : filters.themeMatch}>
                        <option value="any">Any selected</option>
                        <option value="all">All selected</option>
                      </select>
                    </label>
                  ) : null}
                  <TagChoices name={key} options={options} selected={filters.tags[key] ?? []} limit={8} singleChoice={singleChoice} />
                </fieldset>
              ))}

              {tagOptions.notices.length ? (
                <details className={styles.noticeDisclosure}>
                  <summary>Content notices</summary>
                  <fieldset className={styles.tagGroup}>
                    <legend>Hide titles with</legend>
                    <TagChoices name="notices" options={tagOptions.notices} selected={filters.tags.notices ?? []} limit={8} />
                  </fieldset>
                </details>
              ) : null}
            </div>
          </details>
        ) : null}

        <div className={styles.filterActions}>
          <button className="button" type="submit">
            Apply
          </button>
          <Link className="textlink" href="/?find=1">
            Clear
          </Link>
        </div>
      </form>

      {chips.length ? (
        <div className={styles.activeFilters} aria-label="Active filters">
          <p className={styles.filterLabel}>Active filters</p>
          <div className={styles.filterChips}>
            {chips.map((chip) => (
              <FilterChip key={`${chip.label}:${chip.href}`} {...chip} />
            ))}
            <Link className={styles.clearAll} href="/?find=1">
              Clear all
            </Link>
          </div>
        </div>
      ) : null}

      <p className={styles.filterCount} aria-live="polite">
        {resultCount} {resultCount === 1 ? "title" : "titles"}
      </p>
      {resultCount === 0 ? (
        <p className={styles.filterEmpty}>
          No titles match these filters. Remove a filter to broaden your search:{" "}
          {chips.map((chip) => (
            <FilterChip key={`empty:${chip.label}:${chip.href}`} {...chip} />
          ))}
        </p>
      ) : null}
    </div>
  );
}

function TagChoices({
  name,
  options,
  selected,
  limit,
  singleChoice = false,
  kindHeadings = false,
}: {
  name: TagGroup;
  options: (TagOption & { heading?: string })[];
  selected: string[];
  limit: number;
  singleChoice?: boolean;
  kindHeadings?: boolean;
}) {
  const selectedSet = new Set(selected);
  const visible = [...options.slice(0, limit), ...options.slice(limit).filter(({ value }) => selectedSet.has(value))];
  const visibleValues = new Set(visible.map(({ value }) => value));
  const remaining = options.filter(({ value }) => !visibleValues.has(value));

  const choices = (list: typeof options) => {
    const groups = kindHeadings
      ? [...new Set(list.map((option) => option.heading))]
      : [undefined];
    return groups.map((heading) => (
      <div className={heading ? styles.kindSection : undefined} key={heading ?? name}>
        {heading ? <h3 className={styles.kindHeading}>{heading}</h3> : null}
        <div className={styles.tagChoices}>
          {list.filter((option) => !heading || option.heading === heading).map(({ value, count }) => (
            <label className={styles.tagChoice} key={value}>
              <input
                type={singleChoice ? "radio" : "checkbox"}
                name={name}
                value={value}
                defaultChecked={selectedSet.has(value)}
              />
              <span>{optionLabel({ value, count })}</span>
            </label>
          ))}
        </div>
      </div>
    ));
  };

  return (
    <>
      {choices(visible)}
      {remaining.length ? (
        <details className={styles.showAll}>
          <summary>Show all ({options.length})</summary>
          {choices(remaining)}
        </details>
      ) : null}
    </>
  );
}
