"use server";
import { z } from "zod";
import { storeSlugPattern } from "@/lib/store-path";
import { maxLineQuantity } from "@/modules/orders/rules";
import { loadStoreCart, type CartView } from "./cart";
import { maxCartLines } from "./cart-store";

const cartInput = z.object({
  slug: z.string().max(60).regex(storeSlugPattern),
  lines: z
    .array(
      z.object({
        variantId: z.uuid(),
        quantity: z.number().int().min(1).max(maxLineQuantity),
      }),
    )
    .max(maxCartLines)
    .refine(
      (lines) => new Set(lines.map((line) => line.variantId.toLowerCase())).size === lines.length,
      "Each variant once",
    ),
});

export type CartResult = { ok: true; cart: CartView } | { ok: false };

/**
 * Prices the browser's cart for whoever is viewing the store. Server actions are
 * never cached, so an approved buyer's prices go to that buyer only.
 */
export async function loadCartAction(slug: string, lines: unknown): Promise<CartResult> {
  const input = cartInput.safeParse({ slug, lines });
  if (!input.success) return { ok: false };
  try {
    const cart = await loadStoreCart(input.data.slug, input.data.lines);
    return cart ? { ok: true, cart } : { ok: false };
  } catch (error) {
    // A cart too large to total safely.
    if (error instanceof RangeError) return { ok: false };
    throw error;
  }
}
