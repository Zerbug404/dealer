"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { businessTypeLabels, businessTypes } from "@/modules/accounts/business-types";
import {
  checkSlugAction,
  createBusinessAction,
  type CreateBusinessState,
  type SlugCheck,
} from "@/modules/accounts/actions";
import { slugProblem, suggestSlug } from "@/modules/accounts/rules";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { storeDomain } from "@/lib/site";
import { Input, PrefixInput } from "@/ui/input";
import { Select } from "@/ui/select";

const fieldOrder = ["name", "slug", "whatsapp", "businessType", "city"] as const;

export function CreateBusinessForm({ next }: { next?: string | null }) {
  const [state, formAction, submitting] = useActionState<CreateBusinessState, FormData>(
    createBusinessAction,
    {},
  );
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugBlurred, setSlugBlurred] = useState(false);
  const [check, setCheck] = useState<SlugCheck | null>(null);
  const [failedCheck, setFailedCheck] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [checking, startCheck] = useTransition();
  // Fields changed since the last submit no longer show that submit's error.
  const [changed, setChanged] = useState<{ after: CreateBusinessState; fields: string[] }>({
    after: state,
    fields: [],
  });
  const changedFields = changed.after === state ? changed.fields : [];
  const errors = Object.fromEntries(
    Object.entries(state.errors ?? {}).filter(([field]) => !changedFields.includes(field)),
  ) as NonNullable<CreateBusinessState["errors"]>;

  // Show format problems once the person has left the field or the address is long enough.
  const localProblem =
    slug && (slugBlurred || slug.length >= 3 || state.values?.slug === slug)
      ? slugProblem(slug)
      : null;

  useEffect(() => {
    if (!slug || slugProblem(slug)) return;
    const timer = setTimeout(() => {
      startCheck(async () => {
        try {
          setCheck(await checkSlugAction(slug));
        } catch {
          setFailedCheck(slug);
        }
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [slug]);

  // After a submit with errors, move to the first wrong field so its error is read out.
  useEffect(() => {
    const first = fieldOrder.find((field) => state.errors?.[field]);
    if (first) formRef.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
  }, [state]);

  const current = check?.slug === slug ? check : null;
  const serverSlugError = state.values?.slug === slug ? state.errors?.slug : undefined;
  const slugError =
    localProblem ??
    serverSlugError ??
    (current && !current.available ? current.message : undefined);
  const lasting = "It cannot be changed later.";
  const slugStatus = !slug
    ? `Buyers open your store at this link. ${lasting}`
    : slugProblem(slug)
      ? `Use 3 to 40 lowercase letters, numbers and hyphens. ${lasting}`
      : failedCheck === slug && !current
        ? "This link could not be checked now. It is checked again when you create the business."
        : checking || !current
          ? "Checking this link."
          : `Available. Your store will be at ${storeDomain}/${slug}. ${lasting}`;

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-5"
      noValidate
      onChange={(event) => {
        const target = event.target as EventTarget;
        const field = target instanceof HTMLElement ? (target.getAttribute("name") ?? "") : "";
        setChanged((previous) => ({
          after: state,
          fields: [...(previous.after === state ? previous.fields : []), field],
        }));
      }}
    >
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {state.formError ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {state.formError}
        </p>
      ) : null}

      <Field id="name" label="Business name" error={errors.name}>
        <Input
          name="name"
          autoComplete="organization"
          maxLength={120}
          required
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (!slugEdited) setSlug(suggestSlug(event.target.value));
          }}
        />
      </Field>

      <Field id="slug" label="Store link" hint={slugStatus} error={slugError} live>
        <PrefixInput
          prefix={storeDomain}
          name="slug"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={40}
          required
          value={slug}
          onBlur={() => setSlugBlurred(true)}
          onChange={(event) => {
            setSlugEdited(true);
            setSlug(event.target.value.toLowerCase());
          }}
        />
      </Field>

      <Field
        id="whatsapp"
        label="WhatsApp number"
        hint="Orders from your store open on this number. For example 077 123 4567."
        error={errors.whatsapp}
      >
        <Input
          name="whatsapp"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          defaultValue={state.values?.whatsapp}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="businessType" label="Business type" error={errors.businessType}>
          <Select name="businessType" required defaultValue={state.values?.businessType ?? ""}>
            <option value="" disabled>
              Choose a type
            </option>
            {businessTypes.map((type) => (
              <option key={type} value={type}>
                {businessTypeLabels[type]}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="city" label="City" error={errors.city}>
          <Input
            name="city"
            autoComplete="address-level2"
            maxLength={80}
            required
            defaultValue={state.values?.city}
          />
        </Field>
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? "Creating business" : "Create business"}
      </Button>
    </form>
  );
}
