"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { businessTypeLabels, businessTypes } from "@/modules/accounts/business-types";
import { registerForBetaAction, type BetaFormState } from "@/modules/admin/beta-actions";
import {
  betaFields,
  betaWants,
  betaWantsLabels,
  type BetaPageText,
} from "@/modules/admin/beta-rules";
import { Button, buttonClasses } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";
import { TurnstileCheck } from "@/ui/turnstile-check";
import { CityField } from "../../w/city-field";
import { FormError } from "../../w/form-error";
import { useBusinessForm } from "../../w/use-business-form";
import { AskOnWhatsApp } from "./ask-on-whatsapp";

/** What someone sees after registering. WhatsApp is only an extra here. */
function Registered({
  thanks,
  whatsapp,
  email,
}: {
  thanks: string;
  whatsapp: string | null;
  email: string | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The page was scrolled down to the button.
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="outline-none">
        You are registered
      </h1>
      <p className="mb-4 wrap-anywhere text-text-secondary">{thanks}</p>
      <p className="mb-8 text-small text-text-secondary">
        If this WhatsApp number was registered before, we keep the details sent first.
        {email ? (
          <>
            {" "}
            To change them, write to{" "}
            <a
              href={`mailto:${email}`}
              className="wrap-anywhere text-brand-600 underline underline-offset-2"
            >
              {email}
            </a>
            .
          </>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className={buttonClasses({ size: "lg" })}>
          Back to the website
        </Link>
        <AskOnWhatsApp href={whatsapp} />
      </div>
    </>
  );
}

type BetaFormProps = {
  text: BetaPageText;
  /** DEALER's WhatsApp, for questions. */
  whatsapp: string | null;
  /** DEALER's address, for a change to the details. */
  email: string | null;
  siteKey: string | null;
};

export function BetaForm({ text, whatsapp, email, siteKey }: BetaFormProps) {
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [nudge, setNudge] = useState(0);

  const { state, errors, submitting, form } = useBusinessForm(
    async (_previous: BetaFormState, formData: FormData): Promise<BetaFormState> => {
      try {
        return await registerForBetaAction(formData);
      } catch {
        const values = Object.fromEntries(
          betaFields.map((field) => [field, String(formData.get(field) ?? "")]),
        );
        return { formError: "Nothing was sent. Check your connection and try again.", values };
      } finally {
        // Each token is good for sending once.
        setRound((current) => current + 1);
      }
    },
    betaFields,
  );
  if (state.registered)
    return <Registered thanks={text.thanks} whatsapp={whatsapp} email={email} />;
  const { values } = state;

  return (
    <>
      <h1 className="wrap-anywhere">{text.heading}</h1>
      <p className="mb-8 wrap-anywhere text-text-secondary">{text.intro}</p>
      <form
        {...form}
        onSubmit={(event) => {
          if (!siteKey || token) return;
          event.preventDefault();
          setNudge((current) => current + 1);
        }}
        className="flex flex-col gap-5"
      >
        <Field id="person" label="Full name" error={errors.person}>
          <Input
            name="person"
            autoComplete="name"
            maxLength={80}
            required
            defaultValue={values?.person}
          />
        </Field>
        <Field
          id="email"
          label="Google email"
          hint="Use the Google email address you will sign in to DEALER with."
          error={errors.email}
        >
          <Input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            defaultValue={values?.email}
          />
        </Field>
        <Field id="name" label="Business name" error={errors.name}>
          <Input
            name="name"
            autoComplete="organization"
            maxLength={120}
            required
            defaultValue={values?.name}
          />
        </Field>
        <Field
          id="whatsapp"
          label="WhatsApp number"
          hint="For example 077 123 4567."
          error={errors.whatsapp}
        >
          <Input
            name="whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            defaultValue={values?.whatsapp}
          />
        </Field>
        <CityField defaultValue={values?.city} error={errors.city} required />
        <fieldset
          className="flex flex-col gap-1"
          aria-describedby={errors.wants ? "wants-error" : undefined}
        >
          <legend className="mb-1 text-body font-medium text-text">I want to</legend>
          <div className="flex flex-wrap gap-x-6">
            {betaWants.map((option, index) => (
              <label
                key={`${option}-${values?.wants}`}
                className="flex min-h-touch cursor-pointer items-center gap-3"
              >
                <input
                  type="radio"
                  id={index === 0 ? "wants" : undefined}
                  name="wants"
                  value={option}
                  required
                  defaultChecked={values?.wants === option}
                  className="size-5 shrink-0 cursor-pointer accent-brand-600"
                />
                <span className="text-body-lg text-text sm:text-body">
                  {betaWantsLabels[option]}
                </span>
              </label>
            ))}
          </div>
          {errors.wants ? (
            <p id="wants-error" className="text-small text-danger">
              {errors.wants}
            </p>
          ) : null}
        </fieldset>
        <Field id="businessType" label="Business type (optional)" error={errors.businessType}>
          <Select
            key={values?.businessType}
            name="businessType"
            {...(values?.businessType ? { defaultValue: values.businessType } : {})}
          >
            <option value="">Choose a type</option>
            {businessTypes.map((type) => (
              <option key={type} value={type}>
                {businessTypeLabels[type]}
              </option>
            ))}
          </Select>
        </Field>
        {siteKey ? (
          <>
            <input type="hidden" name="check" value={token ?? ""} />
            <TurnstileCheck
              siteKey={siteKey}
              action="beta"
              round={round}
              nudge={nudge}
              onToken={setToken}
            />
          </>
        ) : null}
        <FormError>{state.formError}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? "Sending" : "Register"}
        </Button>
        <p className="text-small text-text-secondary">
          We use these details only to run the beta and contact you about it. See the{" "}
          <Link href="/privacy" className="text-brand-600 underline underline-offset-2">
            privacy policy
          </Link>
          .
        </p>
      </form>
    </>
  );
}
