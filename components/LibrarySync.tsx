"use client";

import { useEffect } from "react";
import { startLibrarySync } from "@/lib/library-sync";
import { authClient } from "@/src/auth/client";

/** Keeps a signed-in reader's books in step with their account. Anonymous: does nothing, the books stay in this browser. */
export function LibrarySync() {
  const userId = authClient.useSession().data?.user.id;
  useEffect(() => (userId ? startLibrarySync(userId) : undefined), [userId]);
  return null;
}
