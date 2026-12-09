// No imports: proxy.ts reads this, and the proxy must stay free of node-only code (see tests/auth-gate.test.ts).

/** The signing secret outside production, when BETTER_AUTH_SECRET is not set. Never used in production. */
export const DEV_SECRET = "dev-only-secret-never-use-this-in-production";
