import { afterEach, expect, it, vi } from "vitest";
import { emailConfigured, sendEmail } from "./email";

const email = {
  to: ["owner@example.test"],
  subject: "New order",
  text: "Hello",
  idempotencyKey: "new-order/1",
};
const keys = { apiKey: "re_secret", from: "DEALER <orders@example.test>" };

/** Answers each call with the next status; "down" throws like a lost connection. */
function resend(...answers: (number | "down")[]) {
  return vi.fn<typeof fetch>(async () => {
    const answer = answers.shift();
    if (answer === "down") throw new TypeError("fetch failed");
    return new Response("{}", { status: answer });
  });
}

afterEach(() => vi.restoreAllMocks());

it("is configured only with both a key and a sender", () => {
  expect(emailConfigured(keys)).toBe(true);
  expect(emailConfigured({ apiKey: "re_secret" })).toBe(false);
  expect(emailConfigured({ from: keys.from })).toBe(false);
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
    from: keys.from,
    to: email.to,
    subject: email.subject,
    text: email.text,
  });
});

it("sends nothing without a key or anyone to send to", async () => {
  const fetcher = resend();
  expect(await sendEmail(email, { from: keys.from, fetcher })).toBe(false);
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
