import { cloudflareEnv, type EmailBinding } from "@/src/cloudflare/env";

const SEND_DEADLINE_MS = 10_000;
const RESET_SUBJECT = "Reset your ifstori password";

type ResetMailTransport = { binding: EmailBinding; from: string };

// `next dev` has no Worker bindings. This no-op lets the local form exercise
// the native flow without sending or retaining a message.
const localStub: EmailBinding = { send: async () => ({ messageId: "local-stub" }) };

export function passwordResetTransport(): ResetMailTransport | null {
  const from = process.env.MAIL_FROM?.trim();
  if (!from) return null;
  const binding = process.env.NODE_ENV === "development" ? localStub : cloudflareEnv()?.EMAIL;
  return binding ? { binding, from } : null;
}

export function passwordResetCallbackURL(): string | null {
  const configured = process.env.BETTER_AUTH_URL;
  if (!configured) return null;
  try {
    const origin = new URL(configured);
    if ((origin.protocol !== "https:" && origin.protocol !== "http:") || origin.username || origin.password) return null;
    if (process.env.NODE_ENV === "production" && origin.protocol !== "https:") return null;
    return new URL("/sign-in/reset-password", origin).toString();
  } catch {
    return null;
  }
}

export function passwordResetConfigured(): boolean {
  return Boolean(passwordResetTransport() && passwordResetCallbackURL());
}

function trustedResetLink(value: string): string | null {
  const callbackURL = passwordResetCallbackURL();
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!callbackURL || !baseURL) return null;

  try {
    const base = new URL(baseURL);
    const url = new URL(value);
    const path = url.pathname.split("/").filter(Boolean);
    if (
      url.origin !== base.origin ||
      url.username ||
      url.password ||
      url.hash ||
      url.searchParams.get("callbackURL") !== callbackURL ||
      [...url.searchParams.keys()].some((key) => key !== "callbackURL") ||
      path.length < 2 ||
      path[path.length - 2] !== "reset-password" ||
      !path[path.length - 1]
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function sendPasswordResetEmail(transport: ResetMailTransport, to: string, url: string): Promise<void> {
  const link = trustedResetLink(url);
  if (!link) return;

  const text = `Reset your ifstori password: ${link}\n\nIf you didn’t request this, ignore this email.`;
  const html = `<p><a href="${escapeHtml(link)}">Reset your ifstori password</a></p><p>If you didn’t request this, ignore this email.</p>`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Email send deadline exceeded")), SEND_DEADLINE_MS);
  });

  try {
    await Promise.race([
      Promise.resolve().then(() =>
        transport.binding.send({ to, from: transport.from, subject: RESET_SUBJECT, html, text }),
      ),
      deadline,
    ]);
  } catch {
    // One bounded attempt only. Never log the provider error or repeat an ambiguous send.
  } finally {
    if (timer) clearTimeout(timer);
  }
}
