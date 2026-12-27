"use client";

import { Check, Copy, MessageCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/time";
import { createInviteAction } from "@/modules/accounts/team-actions";
import { Button, buttonClasses } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";

type CreatedLink = { id: string; link: string; role: "owner" | "staff"; expires: string };

type InviteFormProps = {
  slug: string;
  /** False for a business that only buys. */
  sells: boolean;
  businessName: string;
  timeZone: string;
  /** Links that still work. A new link leaves the form once it is used or cancelled. */
  liveLinkIds: string[];
};

export function InviteForm({ slug, sells, businessName, timeZone, liveLinkIds }: InviteFormProps) {
  const [role, setRole] = useState<"staff" | "owner">("staff");
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function create() {
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const result = await createInviteAction(slug, role);
      if (result.ok) {
        setCreated({
          id: result.id,
          link: result.link,
          role: result.role,
          expires: formatDateTime(new Date(result.expiresAt), timeZone),
        });
      } else {
        setError(result.error);
      }
    });
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Copying did not work. Select the link and copy it yourself.");
    }
  }

  const whatsappText = (link: string, invitedRole: "owner" | "staff") =>
    `You're invited to join ${businessName} on DEALER as ${invitedRole === "owner" ? "an owner" : "staff"}. Open this link to join: ${link}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-start gap-4">
        <Field
          id="invite-role"
          label="Role"
          hint={
            role === "owner"
              ? `Owners can change settings${sells ? ", prices" : ""} and the team. Owner links work for 24 hours.`
              : `Staff ${sells ? "manage products and orders" : "can order and see purchases"}. Staff links work for 7 days.`
          }
          className="w-full sm:max-w-sm"
        >
          <Select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
            <option value="staff">Staff</option>
            <option value="owner">Owner</option>
          </Select>
        </Field>
        <Button onClick={create} disabled={pending}>
          {pending ? "Creating..." : "Create invite link"}
        </Button>
      </div>

      <p role="alert" className="text-small text-danger empty:sr-only">
        {error}
      </p>

      {created && liveLinkIds.includes(created.id) ? (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-bg p-4">
          <Field
            id="invite-link"
            label={`Invite link for ${created.role === "owner" ? "an owner" : "staff"}`}
            hint={`Shown only now. Works once, until ${created.expires}.`}
          >
            <Input
              readOnly
              value={created.link}
              className="font-mono text-body-lg sm:text-small"
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              onClick={() => copy(created.link)}
            >
              {copied ? (
                <Check aria-hidden strokeWidth={1.5} />
              ) : (
                <Copy aria-hidden strokeWidth={1.5} />
              )}
              {copied ? "Copied" : "Copy link"}
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText(created.link, created.role))}`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: "secondary", className: "w-full sm:w-auto" })}
            >
              <MessageCircle aria-hidden strokeWidth={1.5} />
              Share on WhatsApp
            </a>
          </div>
          <p role="status" className="sr-only">
            {copied ? "Link copied" : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}
