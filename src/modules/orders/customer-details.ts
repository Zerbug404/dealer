// Deleting a guest customer's details (docs/specs/M6-launch.md, ticket 7): their orders
// and bills keep every number, line and total, without saying who they were.
import { sql } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";
import { deleteGuestBillDetails } from "@/modules/billing/bills";

/** The guest has ordered, or been deleted, since the owner looked. Nothing was changed. */
export class CustomerOrdersChangedError extends Error {
  constructor() {
    super("The customer's orders changed");
    this.name = "CustomerOrdersChangedError";
  }
}

/**
 * Deletes the details of the guest with this phone number (digits, as stored) from the
 * business's orders and bills, only when they have as many orders as the owner was
 * shown: a new one may still need their number. Owners only.
 */
export function deleteGuestDetails(
  businessId: string,
  userId: string,
  phone: string,
  shownOrders: number,
): Promise<void> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // Orders first: this waits for a bill being issued from one of them, so the
      // second statement sees that bill too.
      const [row] = await tx.execute<{ changed: number }>(
        sql`select app.delete_guest_order_details(${phone}) as changed`,
      );
      // Undoes the deletion too.
      if (Number(row?.changed ?? 0) !== shownOrders) throw new CustomerOrdersChangedError();
      await deleteGuestBillDetails(tx, phone);
    },
    { requireRole: "owner" },
  );
}
