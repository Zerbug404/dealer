/**
 * Which hosted Supabase project is which, by project id. A name can be changed or
 * mistyped; the id is part of every address and login, so checks compare ids.
 * These ids are public (they are in every storage address), not secrets.
 */
export const supabaseProjects = {
  /** The live database behind www.dealer.lk. Called dealer-dev until the databases are separated. */
  production: "nlbqzianklwhafqoakii",
} as const;

const projectId = /^[a-z]{20}$/;

export function isProjectId(value: string): boolean {
  return projectId.test(value);
}
