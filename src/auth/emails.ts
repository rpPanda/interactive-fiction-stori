// The addresses the owner's environment names. Read per call, so a test or a Worker binding change is seen at once.

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/** Addresses on the allowlist that may build on the site's own keys (SITE_KEY_ALLOWLIST, comma separated). */
export function siteKeyAllowlist(): string[] {
  return list(process.env.SITE_KEY_ALLOWLIST);
}

export function onSiteKeyAllowlist(email: string): boolean {
  return siteKeyAllowlist().includes(email.trim().toLowerCase());
}

/** The owner's address and the allowlist: nobody may claim these by signing up on the web. */
export function isReservedEmail(email: string): boolean {
  const address = email.trim().toLowerCase();
  return list(process.env.OWNER_EMAIL).includes(address) || siteKeyAllowlist().includes(address);
}
