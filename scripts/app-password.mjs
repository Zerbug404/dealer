// Gives the app's database login (dealer_app) a new password, step by step, without showing it.
// Usage: node scripts/app-password.mjs '<transaction pooler address from Supabase's Connect window>'
// Run by the founder (docs/app-password.md). It changes nothing itself: the founder pastes the
// address into Vercel and the SQL into Supabase. Docker is used to test the new login.
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { projectOf, supabaseProjects } from "../src/lib/supabase-projects.mjs";
import { docker, requireDocker } from "./backup/supabase.mjs";

const image = "postgres:17-alpine";

/**
 * What Postgres stores for a password (SCRAM-SHA-256, RFC 7677). Sending this instead of the
 * password keeps the password out of Supabase's query history and logs.
 */
export function storedPassword(password, salt = randomBytes(16)) {
  const rounds = 4096;
  const salted = pbkdf2Sync(password, salt, rounds, 32, "sha256");
  const key = (name) => createHmac("sha256", salted).update(name).digest();
  const storedKey = createHash("sha256").update(key("Client Key")).digest("base64");
  const serverKey = key("Server Key").toString("base64");
  return `SCRAM-SHA-256$${rounds}:${salt.toString("base64")}$${storedKey}:${serverKey}`;
}

export function passwordSql(password) {
  return `alter role dealer_app with login password '${storedPassword(password)}';`;
}

/** The app's address, from the one Supabase shows for the postgres login. */
export function appAddress(shown, password) {
  // Supabase shows [YOUR-PASSWORD], whose brackets are not valid in an address.
  const address = shown.trim().replace(/:[^:@/]*@/, "@");
  const project = projectOf(address);
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (!Object.values(supabaseProjects).includes(project) || url?.port !== "6543") {
    // Never print the address: someone may paste one that holds a password.
    throw new Error(
      "That is not the transaction pooler address (port 6543) of a DEALER project. Copy it from Connect in Supabase.",
    );
  }
  url.username = `dealer_app.${project}`;
  url.password = password;
  return url;
}

function copy(text) {
  const [command, ...args] = { win32: ["clip"], darwin: ["pbcopy"] }[process.platform] ?? [
    "xclip",
    "-selection",
    "clipboard",
  ];
  const result = spawnSync(command, args, {
    input: text,
    stdio: ["pipe", "ignore", "ignore"],
  });
  if (result.error || result.status !== 0) throw new Error("The clipboard could not be used.");
}

/** Signs in once as the app. The password goes through the environment, not the command line. */
export function signIn(url, options = []) {
  const settings = ["-e", "PGPASSWORD", "-e", "PGSSLMODE", "-e", "PGCONNECT_TIMEOUT=15"];
  const login = ["-h", url.hostname, "-p", url.port, "-U", decodeURIComponent(url.username)];
  const query = ["-d", "postgres", "-X", "-A", "-t", "-c", "select current_user"];
  const result = docker(
    ["run", "--rm", ...options, ...settings, image, "psql", ...login, ...query],
    {
      env: {
        ...process.env,
        PGPASSWORD: decodeURIComponent(url.password),
        PGSSLMODE: process.env.PGSSLMODE ?? "require",
      },
    },
  );
  return result.status === 0 && result.stdout.trim() === "dealer_app";
}

async function main(shown) {
  if (!shown) throw new Error("Give the transaction pooler address, in quotes.");
  const password = randomBytes(32).toString("base64url");
  const url = appAddress(shown, password);
  const project = projectOf(url.href);
  const live = project === supabaseProjects.production;
  // Before anything changes, so that a missing tool can't hold up the last step.
  requireDocker();
  if (docker(["pull", "-q", image]).status !== 0) {
    throw new Error("Docker could not download the login test. Nothing was changed.");
  }

  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`\nProject ${project} (${live ? "PRODUCTION, the live site" : "development"})`);
    copy(url.href);
    console.log("\n1. The new DATABASE_URL is on your clipboard. Never paste it into a chat.");
    console.log(
      live
        ? "   In Vercel, edit DATABASE_URL: paste it as the value, tick only Production, and save.\n   Don't redeploy yet."
        : "   Paste it as DATABASE_URL in .env.local on this computer, or skip this in a rehearsal.",
    );
    await input.question("   Press Enter when it is saved. ");

    copy(passwordSql(password));
    console.log("\n2. The SQL is on your clipboard now. It doesn't contain the password.");
    console.log("   Paste it here and click Run:");
    console.log(`   https://supabase.com/dashboard/project/${project}/sql/new`);
    if (live)
      console.log("   From then until step 3 is done, parts of the live site may not load.");
    await input.question("   Press Enter when it says Success. ");

    while (!signIn(url)) {
      copy(passwordSql(password));
      console.log("\n   The new password doesn't work yet. The SQL is on your clipboard again.");
      await input.question("   Run it once more, wait 10 seconds, then press Enter. ");
    }
    copy("cleared");
    console.log("\nPASSED: the app's login works with the new password.");
    if (live) console.log("\n3. Redeploy the live site in Vercel now, then check that it loads.");
  } finally {
    input.close();
  }
}

if (process.argv[1] === import.meta.filename) {
  try {
    await main(process.argv[2]);
  } catch (error) {
    console.error(`\nSTOPPED: ${error.message}`);
    process.exitCode = 1;
  }
}
