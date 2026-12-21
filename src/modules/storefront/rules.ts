// Pure storefront rules (client-safe).

/** A WhatsApp click-to-chat link: https://wa.me/94771234567?text=... */
export function whatsappChatLink(number: string, message: string): string | null {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** The greeting a buyer sends from the store's Contact on WhatsApp button. */
export function storeGreeting(storeName: string): string {
  return `Hello ${storeName}, I found your store on DEALER.`;
}

/** "1 product", "1,580 products". */
export function productCountLabel(total: number): string {
  return `${total.toLocaleString("en-US")} ${total === 1 ? "product" : "products"}`;
}
