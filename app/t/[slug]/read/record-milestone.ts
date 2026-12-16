import { authorizeStoryOwner } from "@/src/auth/access";
import { parseReadingMilestone, recordMilestone } from "@/src/story/milestones";
import { viewerDb } from "@/src/viewer/queries";

export async function recordOwnedReadingMilestone(input: unknown): Promise<boolean> {
  const milestone = parseReadingMilestone(input);
  if (!milestone) return false;

  const { storyId, ...event } = milestone;
  const db = viewerDb();
  const owner = await authorizeStoryOwner(storyId, db);
  if (!owner.ok) return false;

  return recordMilestone(db, owner.story.id, event);
}
