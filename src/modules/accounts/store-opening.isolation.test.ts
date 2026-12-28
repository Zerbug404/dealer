import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allEmailsKey } from "@/lib/email-allowance";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { shareEmailCounts } from "@/test/email-counts";
import {
  addMember,
  admin,
  createBusiness,
  createUser,
  makeAdmin,
  addProductPhoto,
} from "@/test/tenancy";
import { writeEmail } from "@/ui/email/layout";
import {
  decideStoreAction,
  inviteSellerAction,
  withdrawInvitationAction,
} from "@/modules/admin/actions";
import { listBusinesses, listInvitations } from "@/modules/admin/queries";
import { createBusiness as createSellingBusiness } from "./businesses";
import { getStoreOpening, sendStoreRenamedEmail, storeDecisionEmail } from "./store-opening";
import { requestStoreOpeningAction } from "./store-opening-actions";

// Asking to open a store, DEALER's answer and the emails about both (decision 0032).

const session = vi.hoisted(() => ({
  current: null as { id: string; email: string; sessionId: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.current) throw new Error("signed out");
    return session.current;
  },
  getAdminSession: async () => session.current,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const later = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", () => ({
  after: (work: () => Promise<unknown>) => {
    later.push(work());
  },
}));
// The photos whose resized copies would be cleared.
const closed = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/photo-cache", () => ({
  closePhotosLater: async (find: () => Promise<string[]> | string[]) =>
    void closed.push(...(await find())),
}));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));

const signIn = (id: string) => {
  session.current = { id, email: "", sessionId: "", twoStep: false };
};

let sent: { from: string; to: string[]; subject: string; text: string }[];
/** The emails since the last call. */
async function emails() {
  await Promise.all(later.splice(0));
  return sent.splice(0);
}

shareEmailCounts();
beforeEach(async () => {
  await admin().execute(sql`delete from rate_limits where key = ${allEmailsKey}`);
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_DOMAIN", "notify.dealer.test");
  vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "support@dealer.test");
  sent = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response("{}");
  });
  session.current = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function closedStore(name = "Asha Imports") {
  const store = await createBusiness({ name, storeState: "closed" });
  await admin().execute(
    sql`update businesses set whatsapp = '+94771234567' where id = ${store.businessId}`,
  );
  await admin().execute(
    sql`insert into products (business_id, name) values (${store.businessId}, 'Lamp')`,
  );
  return store;
}

describe("asking to open", () => {
  it("works for the owner, once, and tells DEALER with a link to the business", async () => {
    const store = await closedStore();
    signIn(store.userId);
    expect(await requestStoreOpeningAction(store.slug)).toEqual({ ok: true });
    const [email, ...more] = await emails();
    expect(more).toEqual([]);
    expect(email).toMatchObject({
      from: "DEALER Stores <stores@notify.dealer.test>",
      to: ["support@dealer.test"],
      subject: "A store asks to open",
    });
    expect(email!.text).toContain(`https://www.dealer.test/admin/businesses/${store.businessId}`);
    expect(await requestStoreOpeningAction(store.slug)).toEqual({ ok: true });
    expect(await emails()).toEqual([]);
    expect(await getStoreOpening(store.businessId, store.userId)).toMatchObject({
      state: "waiting",
      requestedAt: expect.any(Date),
    });
  });

  it("says what is missing", async () => {
    const store = await createBusiness({ storeState: "closed" });
    signIn(store.userId);
    expect(await requestStoreOpeningAction(store.slug)).toMatchObject({
      error: expect.stringMatching(/WhatsApp/),
    });
    await admin().execute(
      sql`update businesses set whatsapp = '+94771234567' where id = ${store.businessId}`,
    );
    expect(await requestStoreOpeningAction(store.slug)).toMatchObject({
      error: expect.stringMatching(/product/),
    });
  });

  it("refuses staff, other businesses and signed-out people", async () => {
    const store = await closedStore();
    signIn(await addMember(store.businessId, "staff"));
    expect(await requestStoreOpeningAction(store.slug)).toMatchObject({
      error: expect.stringMatching(/owner/),
    });
    signIn((await createBusiness()).userId);
    expect(await requestStoreOpeningAction(store.slug)).toMatchObject({
      error: expect.stringMatching(/not found/),
    });
    session.current = null;
    await expect(requestStoreOpeningAction(store.slug)).rejects.toThrow("signed out");
    expect(await emails()).toEqual([]);
    expect((await getStoreOpening(store.businessId, store.userId)).state).toBe("closed");
  });
});

describe("DEALER's answer", () => {
  const signInAdmin = async (level: "super" | "restricted" = "super") => {
    session.current = await makeAdmin((await createUser("Admin")).id, level);
    return session.current!;
  };

  it("opens, declines and closes, and tells the owners only", async () => {
    const store = await closedStore();
    await addMember(store.businessId, "staff");
    const owner = `${store.userId}@example.test`;
    signIn(store.userId);
    await requestStoreOpeningAction(store.slug);
    await emails();

    const boss = await signInAdmin();
    const waiting = await listBusinesses(boss, { search: store.slug, status: "waiting" });
    expect(waiting.rows.map((row) => [row.id, row.storeState])).toEqual([
      [store.businessId, "waiting"],
    ]);
    expect(waiting.counts.waiting).toBe(1);

    const decide = (decision: "open" | "declined" | "closed", message = "") =>
      decideStoreAction({ businessId: store.businessId, decision, message });
    expect(await decide("declined", "  ")).toEqual({ ok: false, error: "Enter a message." });
    expect(await decide("declined", "Add prices")).toEqual({ ok: true, changed: true });
    const [declined] = await emails();
    expect(declined).toMatchObject({ to: [owner], subject: "Asha Imports was not opened yet" });
    expect(declined!.text).toContain("Add prices");
    expect(await decide("open")).toEqual({ ok: true, changed: false });
    expect(await emails()).toEqual([]);

    signIn(store.userId);
    await requestStoreOpeningAction(store.slug);
    await emails();
    session.current = boss;
    expect(await decide("open")).toEqual({ ok: true, changed: true });
    const [opened] = await emails();
    expect(opened).toMatchObject({ to: [owner], subject: "Asha Imports is open" });
    expect(opened!.text).toContain(`https://www.dealer.test/${store.slug}`);
    const photo = await addProductPhoto(store.businessId);
    expect(closed).toEqual([]);
    expect(await decide("closed", "Paused")).toEqual({ ok: true, changed: true });
    expect((await emails())[0]).toMatchObject({ to: [owner], subject: "Asha Imports was closed" });
    await vi.waitFor(() => expect(closed).toEqual([photo]));
  });

  it("is refused for owners, restricted admins and sessions without a code", async () => {
    const store = await closedStore();
    signIn(store.userId);
    await requestStoreOpeningAction(store.slug);
    await emails();
    const open = () =>
      decideStoreAction({ businessId: store.businessId, decision: "open", message: "" });
    expect(await open()).toMatchObject({ ok: false, needsCode: true });
    session.current = { ...session.current!, twoStep: true, sessionId: crypto.randomUUID() };
    expect(await open()).toEqual({ ok: false, error: "This business was not found." });
    await signInAdmin("restricted");
    expect(await open()).toMatchObject({ error: expect.stringMatching(/super admin/) });
    expect(await inviteSellerAction({ email: "x@example.test" })).toMatchObject({
      error: expect.stringMatching(/super admin/),
    });
    session.current = null;
    expect(await open()).toMatchObject({ error: expect.stringMatching(/Sign in/) });
    expect(await emails()).toEqual([]);
    expect((await getStoreOpening(store.businessId, store.userId)).state).toBe("waiting");
  });

  it("invites a seller and withdraws the invitation", async () => {
    const boss = await signInAdmin();
    const email = `new-${boss.id.slice(0, 8)}@example.test`;
    expect(await inviteSellerAction({ email: "nobody" })).toMatchObject({ ok: false });
    expect(await inviteSellerAction({ email: ` ${email.toUpperCase()}` })).toEqual({
      ok: true,
      email,
    });
    expect(await inviteSellerAction({ email })).toMatchObject({
      error: expect.stringMatching(/already/),
    });
    const find = async () => (await listInvitations(boss)).rows.find((row) => row.email === email)!;
    const { id } = await find();
    expect(await withdrawInvitationAction({ invitationId: id })).toEqual({
      ok: true,
      changed: true,
    });
    expect(await withdrawInvitationAction({ invitationId: id })).toEqual({
      ok: true,
      changed: false,
    });
    expect((await find()).withdrawnAt).toBeInstanceOf(Date);

    // Once used, it leads to the business.
    const seller = await createUser();
    const address = `${seller.id}@example.test`;
    await inviteSellerAction({ email: address });
    const input = {
      name: "Asha Traders",
      slug: `inv-${seller.id.slice(0, 8)}`,
      businessType: "other" as const,
      city: "Kandy",
      whatsapp: "+94771234567",
    };
    const { businessId } = await createSellingBusiness(seller.id, input);
    // Used ones come after every open one, and other tests add their own.
    let used;
    for (let page = 1; !used; page += 1) {
      const { rows } = await listInvitations(boss, { page });
      if (rows.length === 0) break;
      used = rows.find((row) => row.email === address);
    }
    expect(used).toMatchObject({ businessId, businessName: "Asha Traders" });
  });
});

describe("the emails", () => {
  it("tell DEALER about a new name even when the store used up its own emails", async () => {
    const store = await createBusiness();
    const named = { id: store.businessId, slug: store.slug, name: "New" };
    const own = rateLimitKey("store-emails-day", store.slug);
    await hitRateLimit(own, rateLimits.storeEmailsPerDay, rateLimits.storeEmailsPerDay.max);
    expect(await sendStoreRenamedEmail(named, "Old", "https://www.dealer.test")).toBe(true);
    expect(sent[0]).toMatchObject({ to: ["support@dealer.test"] });
    expect(sent[0]!.text).toContain("Now: New");
  });

  it("escape DEALER's message and the store's name", () => {
    const store = { id: "x", slug: "asha", name: "<b>Asha</b>" };
    const { html } = writeEmail(
      storeDecisionEmail(store, "declined", "Use <script>", "https://www.dealer.test"),
      "https://www.dealer.test",
    );
    expect(html).not.toMatch(/<b>Asha|<script>/);
  });
});
