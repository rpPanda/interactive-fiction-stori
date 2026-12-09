"use server";
// The superadmin's page: invitations, and who is an author. Every action is a public POST endpoint, so each checks the
// superadmin itself before it reads the form.

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { authorizeSuperadmin } from "@/src/auth/access";
import { grant, type GrantAction } from "@/src/auth/grant";
import { createInvite, INVITE_PATH, revokeInvite } from "@/src/auth/invites";
import { viewerDb } from "@/src/viewer/queries";

export type Invited = { error: string } | { link: string; email: string } | null;
export type Outcome = { error: string } | { done: string } | null;

const email = z.string().trim().max(254).email();
const id = z.string().max(64);

/** Where the link points: the site's own address when it is set (production), else the address this request came to. */
async function origin(): Promise<string> {
  const set = process.env.BETTER_AUTH_URL;
  if (set) return set.replace(/\/+$/, "");
  const head = await headers();
  const host = head.get("x-forwarded-host") ?? head.get("host") ?? "localhost:3000";
  return `${head.get("x-forwarded-proto") ?? "http"}://${host}`;
}

export async function invite(_: Invited, form: FormData): Promise<Invited> {
  const allowed = await authorizeSuperadmin();
  if (!allowed.ok) return { error: allowed.message };
  const typed = email.safeParse(form.get("email"));
  if (!typed.success) return { error: "Enter the email address of the person to invite." };
  const made = await createInvite(viewerDb(), { email: typed.data, createdBy: allowed.row.id });
  if (!made.ok) return { error: made.message };
  refresh();
  return { link: `${await origin()}${INVITE_PATH}${made.token}`, email: made.email };
}

export async function revoke(form: FormData): Promise<void> {
  if (!(await authorizeSuperadmin()).ok) return;
  const parsed = z.uuid().safeParse(form.get("id"));
  if (parsed.success && (await revokeInvite(viewerDb(), parsed.data))) refresh();
}

async function grantTo(address: string, action: GrantAction, done: string): Promise<Outcome> {
  try {
    const result = await grant(viewerDb(), address, action);
    refresh();
    return { done: result.changes.length ? done : `${result.email}: nothing to change.` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That didn't work." };
  }
}

/** Makes an existing reader an author. */
export async function promote(_: Outcome, form: FormData): Promise<Outcome> {
  if (!(await authorizeSuperadmin()).ok) return { error: "Not allowed." };
  const typed = email.safeParse(form.get("email"));
  if (!typed.success) return { error: "Enter the email address of a reader." };
  const known = await viewerDb().selectFrom("auth_user").select("email").where("email", "=", typed.data.toLowerCase()).executeTakeFirst();
  if (!known) return { error: `There is no account for ${typed.data}. Invite them instead.` };
  return grantTo(typed.data, "author", `${typed.data} is an author now.`);
}

/** An author's account row, by id: the page names rows by id so no address travels in a form. */
async function emailOf(form: FormData): Promise<string | null> {
  const parsed = id.safeParse(form.get("id"));
  if (!parsed.success) return null;
  const row = await viewerDb().selectFrom("auth_user").select("email").where("id", "=", parsed.data).executeTakeFirst();
  return row?.email ?? null;
}

/** Back to reader. Their worlds stay theirs, closed to editing. */
export async function demote(form: FormData): Promise<void> {
  if (!(await authorizeSuperadmin()).ok) return;
  const address = await emailOf(form);
  if (address) await grantTo(address, "revoke-author", "");
}

export async function setSiteKeys(form: FormData): Promise<void> {
  if (!(await authorizeSuperadmin()).ok) return;
  const address = await emailOf(form);
  if (address) await grantTo(address, form.get("on") === "yes" ? "site-keys" : "revoke-site-keys", "");
}
