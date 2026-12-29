import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allEmailsKey } from "@/lib/email-allowance";
import { hitRateLimit, rateLimits } from "@/lib/rate-limit";
import {
  clearDemosAction,
  giveDemoAccessAction,
  sendDemoInvitationAction,
} from "@/modules/admin/actions";
import { listDemoAccess } from "@/modules/admin/queries";
import { shareEmailCounts } from "@/test/email-counts";
import { admin, createUser, makeAdmin } from "@/test/tenancy";
import { samples } from "@/ui/email/samples";
import { demoInvitationEmail } from "./invitation-email";

// The invitation a super admin emails to someone with demo access (decision 0045).

type Session = Awaited<ReturnType<typeof makeAdmin>>;
const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => session.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));

let sent: { from: string; to: string[]; subject: string; html: string; text: string }[];
let answer: number;
const newEmail = () => `demo-${crypto.randomUUID()}@example.com`;
const accessId = async (email: string) => {
  const { people } = await listDemoAccess(session.current as Session);
  return people.find((row) => row.email === email)!.id;
};

shareEmailCounts();
beforeEach(async () => {
  await admin().execute(
    sql`delete from rate_limits where key = ${allEmailsKey} or key like 'store-emails-day:invitations%'`,
  );
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_DOMAIN", "notify.dealer.test");
  sent = [];
  answer = 200;
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response("{}", { status: answer });
  });
  session.current = await makeAdmin((await createUser("Super")).id);
});

describe("demo invitation", () => {
  it("reads as the example shows", () => {
    const now = new Date("2026-12-29T05:00:00Z");
    const until = new Date("2027-01-12T05:00:00Z");
    expect(
      demoInvitationEmail({ email: "nimal@example.com", until }, "https://www.dealer.lk", now),
    ).toEqual(samples["demo-invitation"]);
  });

  it("goes to the invited address alone, with the link and the end date", async () => {
    const email = newEmail();
    expect(await giveDemoAccessAction({ email, days: "14", invite: true })).toMatchObject({
      ok: true,
      invitation: "sent",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: "DEALER <demos@notify.dealer.test>", to: [email] });
    expect(sent[0]!.text).toContain("https://www.dealer.test/demo");
    expect(sent[0]!.text).toContain("Time left: 14 days");
  });

  it("is sent only when asked for", async () => {
    const result = await giveDemoAccessAction({ email: newEmail(), days: "14" });
    expect(result).toEqual({ ok: true, email: expect.any(String), changed: false });
    expect(sent).toEqual([]);
  });

  it("is not repeated for the same end date, and is for a new one", async () => {
    const email = newEmail();
    await giveDemoAccessAction({ email, days: "7", invite: true });
    const id = await accessId(email);
    // Two presses at once as well.
    const again = await Promise.all([1, 2].map(() => sendDemoInvitationAction({ accessId: id })));
    expect(again).toEqual([1, 2].map(() => ({ ok: true, invitation: "recent" })));
    expect(sent).toHaveLength(1);
    expect(await giveDemoAccessAction({ email, days: "30", invite: true })).toMatchObject({
      changed: true,
      invitation: "sent",
    });
    expect(sent[1]!.text).toContain("Time left: 30 days");
  });

  it("can be sent later, and not once the access has ended", async () => {
    const email = newEmail();
    await giveDemoAccessAction({ email, days: "7" });
    const id = await accessId(email);
    expect(await sendDemoInvitationAction({ accessId: id })).toEqual({
      ok: true,
      invitation: "sent",
    });
    await clearDemosAction({ accessId: id, end: true });
    expect((await sendDemoInvitationAction({ accessId: id })).ok).toBe(false);
    expect((await sendDemoInvitationAction({ accessId: crypto.randomUUID() })).ok).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("keeps the access and says so when the email is refused or the day is full", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    answer = 403;
    const refused = newEmail();
    expect(await giveDemoAccessAction({ email: refused, days: "7", invite: true })).toMatchObject({
      ok: true,
      invitation: "failed",
    });
    expect(await accessId(refused)).toBeTruthy();
    await hitRateLimit(allEmailsKey, rateLimits.allEmailsPerDay, rateLimits.allEmailsPerDay.max);
    expect(
      await giveDemoAccessAction({ email: newEmail(), days: "7", invite: true }),
    ).toMatchObject({ ok: true, invitation: "limit" });
  });

  it("can be sent only by a super admin", async () => {
    const email = newEmail();
    await giveDemoAccessAction({ email, days: "7" });
    const id = await accessId(email);
    const helper = await makeAdmin((await createUser("Restricted")).id, "restricted");
    const person = { id: (await createUser()).id, sessionId: "", twoStep: false };
    for (const other of [helper, person, null]) {
      session.current = other;
      expect((await sendDemoInvitationAction({ accessId: id })).ok).toBe(false);
      expect((await giveDemoAccessAction({ email, days: "7", invite: true })).ok).toBe(false);
    }
    expect(sent).toEqual([]);
  });
});
