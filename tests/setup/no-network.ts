// Tests never call a model or any other outside service: only the local database and local servers are reachable.
// Bot runs, simulations and evals run through their own scripts, under a spend cap.
const local = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const realFetch = globalThis.fetch;

globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (!local.has(url.hostname)) return Promise.reject(new Error(`A test tried to reach ${url.host}${url.pathname}; mock the call instead.`));
  return realFetch(input, init);
};
