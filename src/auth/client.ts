import { createAuthClient } from "better-auth/react";

/** Browser side of the accounts. Sign-in and sign-up go through the HTTP route so the rate limits apply. */
export const authClient = createAuthClient();
