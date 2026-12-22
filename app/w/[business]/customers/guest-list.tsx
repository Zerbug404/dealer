import { User } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { DeleteDetails } from "../delete-details";

export type GuestItem = {
  name: string;
  shopName: string | null;
  /** Digits, for links. */
  phone: string;
  whatsapp: string;
  orders: number;
  openOrders: number;
  /** Formatted in the business's time zone. */
  lastOrderAt: string;
};

/** People who ordered without a business account, newest order first. */
export function GuestList({
  slug,
  total,
  guests,
}: {
  slug: string;
  total: number;
  guests: GuestItem[];
}) {
  return (
    <Card className="max-w-3xl">
      {guests.length === 0 ? (
        <EmptyState
          icon={User}
          title="No guests yet"
          description="People who order from your store without a business account show here."
        />
      ) : (
        <CardBody>
          <ul aria-label="Guests" className="flex flex-col divide-y divide-border">
            {guests.map((guest) => (
              <li
                key={guest.phone}
                className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="text-body-lg font-semibold break-words text-text">{guest.name}</h2>
                  {guest.shopName ? (
                    <p className="text-body break-words text-text-secondary">{guest.shopName}</p>
                  ) : null}
                  <a
                    href={`https://wa.me/${guest.phone}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`WhatsApp ${guest.name}, ${guest.whatsapp}`}
                    className="inline-flex min-h-touch items-center gap-2 self-start text-body text-accent tabular-nums underline-offset-4 hover:underline sm:min-h-0"
                  >
                    <WhatsAppMark className="size-4" />
                    {guest.whatsapp}
                  </a>
                  <p className="text-small text-text-secondary tabular-nums">
                    {guest.orders === 1 ? "1 order" : `${guest.orders} orders`} · Last order{" "}
                    {guest.lastOrderAt}
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row">
                  <Link
                    href={`/w/${slug}/orders?status=all&q=${guest.phone}`}
                    aria-label={`View orders from ${guest.name}`}
                    className={buttonClasses({ variant: "secondary" })}
                  >
                    View orders
                  </Link>
                  <DeleteDetails
                    slug={slug}
                    name={guest.name}
                    phone={guest.phone}
                    whatsapp={guest.whatsapp}
                    orders={guest.orders}
                    openOrders={guest.openOrders}
                    focusId="customers-title"
                  />
                </div>
              </li>
            ))}
          </ul>
          {total > guests.length ? (
            <p className="mt-5 border-t border-border pt-4 text-small text-text-secondary">
              Showing the {guests.length} guests with the newest orders, of{" "}
              {total.toLocaleString("en-US")}. Search finds the others by name or phone.
            </p>
          ) : null}
        </CardBody>
      )}
    </Card>
  );
}
