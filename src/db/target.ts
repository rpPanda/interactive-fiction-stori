import pg from "pg";

/** The endpoint the PostgreSQL driver will use, without exposing credentials. */
export function databaseTarget(url: string): string {
  const client = new pg.Client({ connectionString: url });
  return `${client.host}:${client.port}/${client.database}`;
}

/** Exact confirmation required before an operator tool writes to a database. */
export function confirmsDatabaseTarget(url: string, confirmation: string | undefined): boolean {
  return confirmation === databaseTarget(url);
}
