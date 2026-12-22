/**
 * Which hosted Supabase project is which, by project id. A name can be changed or
 * mistyped; the id is part of every address and login, so checks compare ids.
 * Plain JavaScript, so the scripts can read it with any Node.js version.
 * These ids are public (they are in every storage address), not secrets.
 */
/** @type {{ production: string, development?: string }} */
export const supabaseProjects = {
  /** The live database behind www.dealer.lk. Called dealer-dev until the databases are separated. */
  production: "nlbqzianklwhafqoakii",
  // development: added when the separate project exists. Until then, only local databases.
};

const projectId = /^[a-z]{20}$/;

/** @param {string} value */
export function isProjectId(value) {
  return projectId.test(value);
}

/**
 * The project an API or database address belongs to: its id, "local" for this computer,
 * or "unknown". A pooler address names the project in the login (`dealer_app.<id>`).
 * @param {string} address
 * @returns {string}
 */
export function projectOf(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return "unknown";
  }
  const host = url.hostname.toLowerCase();
  if (["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)) return "local";
  const direct = /^(?:db\.)?([a-z]{20})\.supabase\.co$/.exec(host)?.[1];
  if (direct) return direct;
  const login = decodeURIComponent(url.username).split(".").at(-1) ?? "";
  return host.endsWith(".pooler.supabase.com") && isProjectId(login) ? login : "unknown";
}

const addresses = ["NEXT_PUBLIC_SUPABASE_URL", "DATABASE_URL", "DATABASE_ADMIN_URL"];

/**
 * Stops the app when it is set up for the wrong database (docs/decisions/0015). Only a
 * Vercel production deployment may use the production project, and it may use no other.
 * Everything else (Preview, Development, this computer, CI) may use only a local
 * database or the development project. Addresses that are not set are not checked here.
 * @param {Record<string, string | undefined>} [env]
 */
export function assertIsolated(env = process.env) {
  const production = env.VERCEL_ENV === "production";
  for (const name of addresses) {
    const address = env[name];
    if (!address) continue;
    const project = projectOf(address);
    const allowed = production
      ? project === supabaseProjects.production
      : project === "local" || (project !== "unknown" && project === supabaseProjects.development);
    // Never print the address: it can hold a password.
    if (!allowed) {
      throw new Error(
        production
          ? `${name} does not point at the production database (project: ${project}).`
          : `${name} points at ${project === supabaseProjects.production ? "the PRODUCTION database" : `project ${project}`}, which only the live site may use. ` +
              `Use a local or development database. On Vercel, this also happens when "Enable access to System Environment Variables" is off.`,
      );
    }
  }
}
