// The three roles of an account (auth_user.role). Pure: the middleware-safe parts live here, the database changes in grant.ts and invites.ts.
//   reader      everyone who signs up; reads and writes stories, and never sees the author side
//   author      brought in by the superadmin's invitation or promotion; may bring in a book and build a world, on their own key
//               or, when the superadmin allows it for them (auth_user.site_keys), on the site's
//   superadmin  the owner: every author right, every world, the take-downs, /bench, /looks and the admin page
export const ROLES = ["reader", "author", "superadmin"] as const;
export type Role = (typeof ROLES)[number];

/** A stored value as a role; anything else is a reader, the role that holds no power. */
export const roleOf = (value: unknown): Role => (ROLES.includes(value as Role) ? (value as Role) : "reader");

export const mayAuthor = (role: Role) => role === "author" || role === "superadmin";

export const ROLE_WORDS: Record<Role, string> = { reader: "Reader", author: "Author", superadmin: "Superadmin" };
