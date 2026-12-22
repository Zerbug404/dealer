// Runs the Supabase command-line tool, always at one version, on Windows, macOS and Linux.
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

/** The version CI uses too (.github/workflows/ci.yml). npx downloads it on first use. */
const cli = "supabase@3.7.0";

/**
 * npx is a .cmd file on Windows, which only a shell can start. A shell reads one line of
 * text, so this builds it, and refuses anything the shell could read as more than a word.
 */
export function shellLine(words) {
  for (const word of words) {
    if (!/^[\w@.:/=-]+$/.test(word)) throw new Error(`"${word}" can't be used in a command.`);
  }
  return words.join(" ");
}

function npx(args, options) {
  const settings = { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options };
  return process.platform === "win32"
    ? spawnSync(shellLine(["npx", ...args]), { ...settings, shell: true })
    : spawnSync("npx", args, settings);
}

/** Runs a Supabase command in `cwd` and returns what it printed. Throws when it fails. */
export function supabase(args, { cwd, quiet = false } = {}) {
  const result = npx(["--yes", cli, ...args, "--agent", "no"], {
    cwd,
    stdio: ["inherit", "pipe", quiet ? "pipe" : "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `"supabase ${args.slice(0, 2).join(" ")}" failed. ${quiet ? result.stderr : ""}`,
    );
  }
  return result.stdout;
}

export function docker(args, options = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw new Error("Docker was not found. Install and start Docker Desktop.");
  return result;
}

export function requireDocker() {
  if (docker(["version", "--format", "{{.Server.Version}}"]).status !== 0) {
    throw new Error(
      "Docker is not running. Open Docker Desktop, wait for it to start, and try again.",
    );
  }
}

/**
 * Runs SQL inside a local database container, over its own socket: it needs no network.
 * The password is the fixed one that every local Supabase database starts with.
 */
export function psql(container, args, input, user = "postgres") {
  return docker(
    [
      "exec",
      "-i",
      "-e",
      "PGPASSWORD=postgres",
      container,
      "psql",
      "-U",
      user,
      "-d",
      "postgres",
      "-X",
      "-q",
      ...args,
    ].concat(["-v", "ON_ERROR_STOP=1", "-f", "-"]),
    { input },
  );
}

function checked(manifest) {
  if (!manifest) throw new Error("The database did not describe itself.");
  if (manifest.hiddenByRowSecurity !== 0) {
    throw new Error("This login cannot see every row, so a backup would be incomplete.");
  }
  return manifest;
}

const manifestSql = join(import.meta.dirname, "manifest.sql");

/** Describes the database in a container (manifest.sql). */
export function readContainerManifest(container) {
  const result = psql(container, ["-A", "-t"], readFileSync(manifestSql, "utf8"));
  if (result.status !== 0) throw new Error("The restored database did not describe itself.");
  return checked(JSON.parse(result.stdout));
}

/** Describes a database (manifest.sql). `target` is [] for the local stack in `cwd`, or a --remote flag. */
export function readManifest(target, cwd) {
  const file = "manifest-query.sql";
  copyFileSync(manifestSql, join(cwd, file));
  try {
    const output = supabase(
      ["db", "query", ...target, "--read-only", "--file", file, "--output-format", "json"],
      { cwd, quiet: true },
    );
    return checked(JSON.parse(output)[0]?.manifest);
  } finally {
    rmSync(join(cwd, file), { force: true });
  }
}

/** The differences between two manifests, in words. Empty when they match. */
export function differences(expected, actual) {
  const found = [];
  for (const name of new Set([...Object.keys(expected.tables), ...Object.keys(actual.tables)])) {
    const before = expected.tables[name];
    const after = actual.tables[name];
    if (!before || !after) found.push(`${name}: the table is ${before ? "missing" : "new"}`);
    else if (before.rows !== after.rows)
      found.push(`${name}: ${before.rows} rows, now ${after.rows}`);
    else if (before.fingerprint !== after.fingerprint) found.push(`${name}: the contents differ`);
  }
  const lost = expected.rules.filter((rule) => !actual.rules.includes(rule));
  const added = actual.rules.filter((rule) => !expected.rules.includes(rule));
  for (const [what, rules] of [
    ["missing", lost],
    ["new", added],
  ]) {
    if (rules.length === 0) continue;
    const examples = rules.slice(0, 5).map((rule) => rule.replace(/ #\w+$/, ""));
    found.push(
      `${rules.length} access rules or functions are ${what}, such as: ${examples.join("; ")}`,
    );
  }
  return found;
}
