import { authorizeStoryOwner } from "@/src/auth/access";
import { parseReadingMilestone, recordMilestone } from "@/src/story/milestones";
import { viewerDb } from "@/src/viewer/queries";

/**
 * Records an observation the signed-in reader makes of their own story, through the one owner check. Resolves true once it is stored,
 * false when it is refused (no account, a missing or another reader's story, or a step not reached yet), and rejects when storage
 * fails, so a caller can tell a refusal from a failure.
 */
export async function recordOwnedReadingMilestone(input: unknown): Promise<boolean> {
  const milestone = parseReadingMilestone(input);
  if (!milestone) return false;

  const { storyId, ...event } = milestone;
  const db = viewerDb();
  const owner = await authorizeStoryOwner(storyId, db);
  if (!owner.ok) return false;

  return recordMilestone(db, owner.story.id, event);
}
