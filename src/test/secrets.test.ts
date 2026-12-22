import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findSecrets } from "./secrets";

const long = "aB3".repeat(15);

describe("findSecrets", () => {
  // Built from parts, so this file does not hold anything that looks like a secret.
  it.each([
    ["Private key", `${"-----BEGIN"} RSA PRIVATE KEY-----`],
    ["Supabase secret key", `sb_secret${"_"}${long}`],
    ["Supabase access token", `sbp${"_"}${"a1".repeat(20)}`],
    ["Signed token (JWT)", `eyJ${long}.eyJ${long}.${long}`],
    ["Resend key", `re${"_"}aB3dE6gH_${long}`],
    ["Cloudflare Turnstile secret", `0x${"4"}${long}`],
    ["Google client secret", `GOCSPX${"-"}${long}`],
    ["Google API key", `AIza${long.slice(0, 35)}`],
    ["GitHub token", `ghp${"_"}${long}`],
    ["Sentry token", `sntrys${"_"}${long}`],
    ["Anthropic key", `sk-ant${"-"}${long}`],
    ["Stripe key", `sk_live${"_"}${long}`],
    ["AWS key", `AKIA${"A1".repeat(8)}`],
    ["Database password", `postgres://app:${long}@db.example.com:5432/postgres`],
  ])("finds a %s and does not repeat it", (name, secret) => {
    expect(findSecrets(`first line\nKEY=${secret}\n`)).toEqual([`${name} on line 2`]);
  });

  it("allows local databases, placeholders and public keys", () => {
    const text = [
      "postgres://dealer_app:dealer_app@localhost:54329/dealer_test",
      "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      "postgres://dealer_app:password@host:5432/postgres",
      "postgres://dealer_app:${password}@db.example.com/postgres",
      `sb_publishable_${long}`,
      "app.store_checkout() 0x4AAAA",
    ].join("\n");
    expect(findSecrets(text)).toEqual([]);
  });
});

it("no file in the repository holds a secret", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  expect(files.length).toBeGreaterThan(100);
  const problems = files.flatMap((file) => {
    if (/(^|\/)\.env(\.|$)/.test(file) && !file.endsWith(".env.example")) {
      return [`${file}: environment files are never committed`];
    }
    // A file deleted but not yet committed is still listed.
    let text: string;
    try {
      text = readFileSync(file, "latin1");
    } catch {
      return [];
    }
    return findSecrets(text).map((problem) => `${file}: ${problem}`);
  });
  expect(problems, "Replace the secret where it was made; removing it is not enough").toEqual([]);
});
