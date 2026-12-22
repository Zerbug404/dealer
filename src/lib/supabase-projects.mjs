/**
 * Which hosted Supabase project is which, by project id. A name can be changed or
 * mistyped; the id is part of every address and login, so checks compare ids.
 * Plain JavaScript, so the scripts can read it with any Node.js version.
 * These ids are public (they are in every storage address), not secrets.
 */
export const supabaseProjects = {
  /** The live database behind www.dealer.lk. Called dealer-dev until the databases are separated. */
  production: "nlbqzianklwhafqoakii",
};

const projectId = /^[a-z]{20}$/;

/** @param {string} value */
export function isProjectId(value) {
  return projectId.test(value);
}
