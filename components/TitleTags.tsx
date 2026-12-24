import { TAG_GROUP_DEFINITIONS, tagsForRating } from "@/lib/shelf-filter";
import type { Rating } from "@/src/world/operations";
import type { StoryTags } from "@/src/story/tags";

type Props = {
  tags?: StoryTags;
  rating: Rating;
  className?: string;
};

const GROUPS = [{ key: "kind" as const, label: "Kind" }, ...TAG_GROUP_DEFINITIONS];

export function TitleTags({ tags, rating, className }: Props) {
  const allowed = tagsForRating(tags, rating);
  if (!allowed) return null;

  const groups = GROUPS.flatMap(({ key, label }) => {
    const values = allowed[key];
    return values.length ? [{ label, values }] : [];
  });
  if (!groups.length && !allowed.notices.length) return null;

  return (
    <section className={className} aria-label="Story tags">
      {groups.length ? (
        <>
          <h2>Story tags</h2>
          <dl className="title-tag-groups">
            {groups.map(({ label, values }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{values.join(" · ")}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      {allowed.notices.length ? (
        <section className="title-notices" aria-labelledby="content-notices">
          <h2 id="content-notices">Content notices</h2>
          <ul>
            {allowed.notices.map((notice) => <li key={notice}>{notice}</li>)}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
