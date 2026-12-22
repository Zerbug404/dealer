// What a leaked secret looks like, for the services DEALER uses and the common ones.
// The repository is public, so a secret in it must be replaced, not only removed.
const patterns: [string, RegExp][] = [
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["Supabase secret key", /\bsb_secret_[\w-]{10,}/g],
  ["Supabase access token", /\bsbp_[a-f0-9]{20,}/g],
  ["Signed token (JWT)", /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{15,}/g],
  ["Resend key", /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/g],
  ["Cloudflare Turnstile secret", /\b0x4[\w-]{30,}/g],
  ["Google client secret", /\bGOCSPX-(?:[\w-]){20,}/g],
  ["Google API key", /\bAIza[\w-]{35}/g],
  ["GitHub token", /\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,})/g],
  ["Sentry token", /\bsntry[su]_[\w+/=-]{20,}/g],
  ["Anthropic key", /\bsk-ant-(?:[\w-]){20,}/g],
  ["Stripe key", /\b[sr]k_live_\w{16,}/g],
  ["AWS key", /\bAKIA[A-Z0-9]{16}\b/g],
];

// Passwords in a database address are fine only for local databases and the example file.
const databaseUrl = /\bpostgres(?:ql)?:\/\/[^\s:/@"'`]+:([^\s@"'`]+)@([^\s:/"'`]+)/g;
const localHosts = new Set(["localhost", "127.0.0.1", "host"]);

/** Names what was found and on which line, never the secret itself: CI logs are public. */
export function findSecrets(text: string): string[] {
  const found = (name: string, index: number) =>
    `${name} on line ${text.slice(0, index).split("\n").length}`;
  return [
    ...patterns.flatMap(([name, pattern]) =>
      [...text.matchAll(pattern)].map((match) => found(name, match.index)),
    ),
    ...[...text.matchAll(databaseUrl)]
      .filter(([, password, host]) => !localHosts.has(host!) && !/^[$<{[]/.test(password!))
      .map((match) => found("Database password", match.index)),
  ];
}
