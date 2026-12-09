export const MIN_PASSWORD = 10;

export const NETWORK = "We couldn't reach the server. Check your connection and try again.";
export const TOO_MANY = "Too many tries. Wait a minute and try again.";
const GENERIC = "Something went wrong on our side. Try again in a moment.";

type AuthError = { status?: number; message?: string; code?: string } | null | undefined;

/** The words for a failed request. `wrong` is what a 400 or 401 means on this form; a server message is shown as it comes. */
export function explain(error: AuthError, wrong: string, badRequestIsWrong = false): string {
  if (!error || !error.status) return NETWORK;
  if (error.status === 429) return TOO_MANY;
  if (error.status >= 500) return GENERIC;
  if (error.status === 401 || (badRequestIsWrong && error.status === 400)) return wrong;
  return error.message?.trim() || wrong;
}
