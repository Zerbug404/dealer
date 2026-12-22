const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The `ssl` option for a database address. The driver connects without encryption
 * unless it is told otherwise, so every address except this computer's own must use
 * TLS, whatever the address says; `verify-full` in the address is kept, as it is
 * stricter. "require" encrypts but does not check the server's certificate: that needs
 * Supabase's own certificate authority file.
 */
export function databaseTls(address: string): false | "require" | "verify-full" {
  const url = new URL(address);
  if (localHosts.has(url.hostname)) return false;
  const asked = url.searchParams.get("sslmode") ?? url.searchParams.get("ssl");
  return asked === "verify-full" ? "verify-full" : "require";
}
