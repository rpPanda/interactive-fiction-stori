import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/src/auth/server";

// getAuth builds on first request, so a build that never serves this route needs no secret.
const handler = (request: Request) => getAuth().handler(request);

export const { GET, POST } = toNextJsHandler(handler);
