"use server";

import { redirect } from "next/navigation";
import { getAuthDatabase } from "@/src/auth/server";
import { verifyEmailToken } from "@/src/auth/verification";

export async function verifyEmail(formData: FormData): Promise<never> {
  const verified = await verifyEmailToken(getAuthDatabase(), formData.get("user"), formData.get("token"));
  redirect(verified ? "/account?verified=1" : "/account?verification=invalid");
}
