// Deleting a guest customer's details (docs/specs/M6-launch.md, ticket 7): their orders
// and bills keep every number, line and total, without saying who they were.
import { sql } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";
import { deleteGuestBillDetails } from "@/modules/billing/bills";

/**
 * Deletes the details of the guest with this phone number (digits, as stored) from the
 * business's orders and bills. Returns how many orders changed. Owners only.
 */
export function deleteGuestDetails(
  businessId: string,
  userId: string,
  phone: string,
): Promise<number> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // Orders first: this waits for a bill being issued from one of them, so the
      // second statement sees that bill too.
      const [row] = await tx.execute<{ changed: number }>(
        sql`select app.delete_guest_order_details(${phone}) as changed`,
      );
      await deleteGuestBillDetails(tx, phone);
      return Number(row?.changed ?? 0);
    },
    { requireRole: "owner" },
  );
}
