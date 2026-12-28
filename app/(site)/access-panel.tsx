"use client";

import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { buyingBusinessInput, formatWhatsapp, normaliseWhatsapp } from "@/modules/accounts/rules";
import { whatsappChatLink } from "@/modules/storefront/rules";
import { Button, buttonClasses } from "@/ui/button";
import { Dialog, SidePanelContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { CityField } from "../w/city-field";
import { accessMessage, type AccessDetails } from "./access-request";
import { join } from "./content";

/** The same rules as adding a business in the app, and the name of the person asking. */
const input = z.object({
  person: z.string().trim().min(1, "Enter your name.").max(80, "Use 80 characters or fewer."),
  business: buyingBusinessInput.shape.name,
  city: buyingBusinessInput.shape.city,
  phone: z.string().transform((value, context) => {
    const number = normaliseWhatsapp(value);
    if (number) return formatWhatsapp(number);
    context.addIssue({
      code: "custom",
      message: "Enter a phone number, for example 077 123 4567 or +44 7700 900123.",
    });
    return z.NEVER;
  }),
});

type Errors = Partial<Record<keyof AccessDetails, string>>;

type AccessPanelProps = {
  /** DEALER's own WhatsApp number. */
  number: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes once the panel has closed. */
  onClosed: () => void;
};

/**
 * Asks who is writing, then opens WhatsApp with one finished message. Nothing is sent to or
 * kept by the website: the visitor sends the message in WhatsApp.
 */
export function AccessPanel({ number, open, onOpenChange, onClosed }: AccessPanelProps) {
  const { panel } = join.pilot;
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  /** The WhatsApp link once the form is complete. */
  const [link, setLink] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = input.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.success) {
      const problems = z.flattenError(result.error).fieldErrors;
      const found: Errors = {};
      for (const field of Object.keys(input.shape) as (keyof AccessDetails)[])
        if (problems[field]) found[field] = problems[field][0];
      setErrors(found);
      form.current?.querySelector<HTMLElement>(`[name="${Object.keys(found)[0]}"]`)?.focus();
      return;
    }
    const href = whatsappChatLink(number, accessMessage(result.data));
    setLink(href);
    // A browser may refuse the new tab: the panel then still holds the link.
    if (href) window.open(href, "_blank", "noopener");
  }

  function clearError(event: FormEvent<HTMLFormElement>) {
    const { name } = event.target as HTMLInputElement;
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SidePanelContent
        title={link ? panel.readyTitle : panel.title}
        description={link ? panel.readyLine : panel.line}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          setLink(null);
          setErrors({});
          onClosed();
        }}
      >
        {link ? (
          <div className="flex flex-col gap-3">
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ size: "lg", className: "w-full" })}
            >
              <WhatsAppMark />
              {panel.again}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <Button variant="secondary" size="lg" onClick={() => onOpenChange(false)}>
              {panel.done}
            </Button>
          </div>
        ) : (
          <form
            ref={form}
            onSubmit={submit}
            onChange={clearError}
            noValidate
            className="flex flex-col gap-5"
          >
            <Field id="person" label="Your name" error={errors.person}>
              <Input name="person" autoComplete="name" maxLength={80} required />
            </Field>
            <Field id="business" label="Business name" error={errors.business}>
              <Input name="business" autoComplete="organization" maxLength={120} required />
            </Field>
            <CityField error={errors.city} required />
            <Field id="phone" label="Phone number" error={errors.phone}>
              <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
            </Field>
            <Button type="submit" size="lg" className="w-full">
              <WhatsAppMark />
              {panel.submit}
            </Button>
          </form>
        )}
      </SidePanelContent>
    </Dialog>
  );
}
