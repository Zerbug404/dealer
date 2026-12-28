import { User } from "lucide-react";
import Link from "next/link";
import { whatsappUrl } from "@/lib/demo";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { RowList, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { DeleteDetails } from "../delete-details";
import { FigureCells, FigureHeads, FigureLines, type CustomerFigures } from "./figures";

export type GuestItem = {
  name: string;
  shopName: string | null;
  /** Digits, for links. */
  phone: string;
  whatsapp: string;
  orders: number;
  openOrders: number;
  figures: CustomerFigures;
};

function Name({ guest }: { guest: GuestItem }) {
  return (
    <>
      <span className="font-medium break-words text-text">{guest.name}</span>
      {guest.shopName ? (
        <span className="text-small break-words text-text-secondary">{guest.shopName}</span>
      ) : null}
    </>
  );
}

function Contact({ guest }: { guest: GuestItem }) {
  return (
    <a
      href={whatsappUrl(guest.phone)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`WhatsApp ${guest.name}, ${guest.whatsapp}`}
      className="inline-flex min-h-touch items-center gap-2 self-start whitespace-nowrap text-accent tabular-nums underline-offset-4 hover:underline lg:min-h-6"
    >
      <WhatsAppMark className="size-4" />
      {guest.whatsapp}
    </a>
  );
}

function Actions({ slug, guest }: { slug: string; guest: GuestItem }) {
  return (
    <>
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
    </>
  );
}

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
    <Card className="overflow-hidden">
      {guests.length === 0 ? (
        <EmptyState
          icon={User}
          title="No guests yet"
          description="People who order from your store without a business account show here."
        />
      ) : (
        <>
          <Table caption="Guests">
            <TableHead>
              <Th>Guest</Th>
              <FigureHeads />
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </TableHead>
            <TableBody>
              {guests.map((guest) => (
                <TableRow key={guest.phone}>
                  <Td>
                    <span className="flex min-w-0 flex-col">
                      <Name guest={guest} />
                      <Contact guest={guest} />
                    </span>
                  </Td>
                  <FigureCells figures={guest.figures} />
                  <Td>
                    <span className="flex flex-wrap justify-end gap-2">
                      <Actions slug={slug} guest={guest} />
                    </span>
                  </Td>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <RowList>
            {guests.map((guest) => (
              <li key={guest.phone} className="flex flex-col gap-3 px-4 py-4">
                <div className="flex min-w-0 flex-col text-body">
                  <Name guest={guest} />
                  <Contact guest={guest} />
                </div>
                <FigureLines figures={guest.figures} />
                <div className="flex flex-wrap gap-2">
                  <Actions slug={slug} guest={guest} />
                </div>
              </li>
            ))}
          </RowList>
          {total > guests.length ? (
            <p className="border-t border-border px-4 py-4 text-small text-text-secondary sm:px-5">
              Showing the {guests.length} guests with the newest orders, of{" "}
              {total.toLocaleString("en-US")}. Search finds the others by name or phone.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
