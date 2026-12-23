import { afterEach, expect, it, vi } from "vitest";
import { emailConfigured, sendEmail } from "./email";

const sentry = vi.hoisted(() => ({ captureException: vi.fn(), flush: vi.fn(async () => true) }));
vi.mock("@sentry/nextjs", () => sentry);

const email = {
  to: ["owner@example.test"],
  subject: "New order",
  html: "<p>Hello</p>",
  text: "Hello",
  sender: "orders" as const,
  idempotencyKey: "new-order/1",
};
const keys = { apiKey: "re_secret", domain: "notify.example.test", replyTo: "help@example.test" };

/** Answers each call with the next status; "down" throws like a lost connection. */
function resend(...answers: (number | "down")[]) {
  return vi.fn<typeof fetch>(async () => {
    const answer = answers.shift();
    if (answer === "down") throw new TypeError("fetch failed");
    return new Response("{}", { status: answer });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("is configured only with both a key and a sending domain", () => {
  expect(emailConfigured(keys)).toBe(true);
  expect(emailConfigured({ apiKey: "re_secret" })).toBe(false);
  expect(emailConfigured({ domain: keys.domain })).toBe(false);
});

it("sends to Resend with the key and the idempotency key", async () => {
  const fetcher = resend(200);
  expect(await sendEmail(email, { ...keys, fetcher })).toBe(true);
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.resend.com/emails");
  expect(init?.headers).toMatchObject({
    Authorization: "Bearer re_secret",
    "Idempotency-Key": "new-order/1",
  });
  expect(JSON.parse(String(init?.body))).toEqual({
    from: "DEALER Orders <orders@notify.example.test>",
    to: email.to,
    reply_to: "help@example.test",
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: { "Auto-Submitted": "auto-generated" },
  });
});

it("names no reply address until there is a contact address", async () => {
  const fetcher = resend(200);
  expect(await sendEmail(email, { ...keys, replyTo: null, fetcher })).toBe(true);
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).not.toHaveProperty("reply_to");
});

it("sends nothing without a key or anyone to send to", async () => {
  const fetcher = resend();
  expect(await sendEmail(email, { domain: keys.domain, fetcher })).toBe(false);
  expect(await sendEmail({ ...email, to: [] }, { ...keys, fetcher })).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it("tries once more after an outage, not after a refusal, and logs nothing private", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const recovers = resend("down", 200);
  expect(await sendEmail(email, { ...keys, fetcher: recovers })).toBe(true);
  expect(recovers).toHaveBeenCalledTimes(2);
  const down = resend(503, "down");
  expect(await sendEmail(email, { ...keys, fetcher: down })).toBe(false);
  expect(down).toHaveBeenCalledTimes(2);
  const refused = resend(403);
  expect(await sendEmail(email, { ...keys, fetcher: refused })).toBe(false);
  expect(refused).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/re_secret|owner@|Hello/);
});

it("sends an alert for an email that was not sent, without who it was for or what it said", async () => {
  vi.stubEnv("SENTRY_DSN", "https://key@example.test/1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sendEmail(email, { ...keys, fetcher: resend("down", 200) })).toBe(true);
  expect(sentry.captureException).not.toHaveBeenCalled();
  expect(await sendEmail(email, { ...keys, fetcher: resend(403) })).toBe(false);
  await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalledOnce());
  const [error, context] = sentry.captureException.mock.calls[0]!;
  expect(error).toMatchObject({ message: "Email not sent: status 403" });
  expect(context).toEqual({ tags: { where: "sendEmail failed" } });
});
