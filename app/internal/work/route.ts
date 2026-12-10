import { runWork, Work } from "@/src/work";
import { holdsWorkSecret } from "@/src/work/secret";

/**
 * Runs one piece of story work (src/work). Only the Worker's queue consumer calls this, with the shared secret; without
 * the secret configured, or with a wrong one, the route does not exist. The work runs to its end inside this request.
 */
export async function POST(request: Request) {
  if (!holdsWorkSecret(request)) return new Response("Not found", { status: 404 });
  const work = Work.safeParse(await request.json().catch(() => null));
  if (!work.success) return new Response("Bad work", { status: 400 });
  await runWork(work.data);
  return new Response(null, { status: 204 });
}
