import { join } from "./content";

/** What someone asking for access tells DEALER. */
export type AccessDetails = { person: string; business: string; city: string; phone: string };

/** The WhatsApp message to DEALER. Without details it is a form to fill in there. */
export function accessMessage(details?: AccessDetails): string {
  const { greeting, request, labels, thanks } = join.pilot.message;
  // Stars make the labels bold in WhatsApp.
  const line = (field: keyof AccessDetails) => `*${labels[field]}:* ${details?.[field] ?? ""}`;
  return [
    greeting,
    "",
    request,
    "",
    line("person"),
    line("business"),
    line("city"),
    line("phone"),
    "",
    thanks,
  ].join("\n");
}
