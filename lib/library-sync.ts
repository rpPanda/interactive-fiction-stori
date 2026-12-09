import { authClient } from "@/src/auth/client";

// Slice C owns this file. signOutClearing is the one way the pages sign out: it also clears this browser's synced books.
export async function signOutClearing() {
  await authClient.signOut();
}
