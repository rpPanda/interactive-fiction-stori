/** Read per request, like WORLD_EDITING, so a Worker or server picks a change up without a rebuild. */

/** When on, every page except the sign-in pages and the auth API needs a signed-in user. Off by default. */
export function siteSigninRequired(): boolean {
  return process.env.SITE_SIGNIN_REQUIRED === "on";
}

/** Web sign-up is open unless SIGNUP is "off"; accounts are then made by script (npm run auth:user). */
export function signupOpen(): boolean {
  return process.env.SIGNUP !== "off";
}

/** When on, the front page and the approved sample titles are listed to search engines (src/story/discovery.ts). Off by default. */
export function publicDiscoveryOn(): boolean {
  return process.env.PUBLIC_DISCOVERY === "on";
}
