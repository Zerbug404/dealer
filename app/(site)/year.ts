/** The year where DEALER works, which starts five and a half hours before the server's. */
export function yearInColombo(now: Date): string {
  return new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Colombo" }).format(now);
}
