// The build output `opennextjs-cloudflare build` writes to .open-next, which does not exist before a build (and is not typed
// by the adapter). Declared by pattern so the app typechecks either way.
interface OpenNextEnv {
  ASSETS: { fetch(request: URL | Request): Promise<Response> };
  EMAIL: {
    send(message: { to: string; from: string; subject: string; html: string; text: string }): Promise<{ messageId: string }>;
  };
  HYPERDRIVE: { connectionString: string };
  IMAGES: { input(stream: ReadableStream): unknown };
  WORK_SECRET: string;
}

declare module "*/.open-next/worker.js" {
  const worker: {
    fetch(request: Request, env: OpenNextEnv, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response>;
  };
  export default worker;
}

declare module "*/.open-next/cloudflare/images.js" {
  export function handleImageRequest(url: URL, headers: Headers, env: OpenNextEnv): Promise<Response>;
}

declare module "*/.open-next/cloudflare/init.js" {
  export function runWithCloudflareRequestContext<T>(
    request: Request,
    env: OpenNextEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void },
    handler: () => Promise<T>,
  ): Promise<T>;
}
