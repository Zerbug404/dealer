"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { storeDomain } from "@/lib/site";
import { checkSlugAction, type SlugCheck } from "@/modules/accounts/actions";
import { slugProblem } from "@/modules/accounts/rules";
import { Field } from "@/ui/field";
import { PrefixInput } from "@/ui/input";

const lasting = "It cannot be changed later.";

/** The store link, checked while the person types. Shows `suggestion` until they type their own. */
export function StoreLinkField({
  suggestion = "",
  submitted,
  submittedError,
}: {
  suggestion?: string;
  /** The link last sent, and what was wrong with it. */
  submitted?: string;
  submittedError?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [blurred, setBlurred] = useState(false);
  const [check, setCheck] = useState<SlugCheck | null>(null);
  const [failedCheck, setFailedCheck] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const slug = typed ?? suggestion;

  // Keep what was typed before the page's scripts were ready. Someone already in the field is
  // about to type, so no suggestion appears under their cursor.
  useLayoutEffect(() => {
    const field = input.current;
    if (field && (field.value || document.activeElement === field)) {
      setTyped(field.value.toLowerCase());
    }
  }, []);

  useEffect(() => {
    if (!slug || slugProblem(slug)) return;
    const timer = setTimeout(() => {
      startCheck(async () => {
        try {
          const result = await checkSlugAction(slug);
          if (result) setCheck(result);
          else setFailedCheck(slug);
        } catch {
          setFailedCheck(slug);
        }
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [slug]);

  // Show format problems once the person has left the field or the address is long enough.
  const localProblem =
    slug && (blurred || slug.length >= 3 || submitted === slug) ? slugProblem(slug) : null;
  const current = check?.slug === slug ? check : null;
  const error =
    localProblem ??
    ((submitted ?? "") === slug ? submittedError : undefined) ??
    (current && !current.available ? current.message : undefined);
  const status = !slug
    ? `Buyers open your store at this link. ${lasting}`
    : slugProblem(slug)
      ? `Use 3 to 40 lowercase letters, numbers and hyphens. ${lasting}`
      : failedCheck === slug && !current
        ? "This link could not be checked now. It is checked again when you send the form."
        : checking || !current
          ? "Checking this link."
          : `Available. Your store will be at ${storeDomain}/${slug}. ${lasting}`;

  return (
    <Field id="slug" label="Store link" hint={status} error={error} live>
      <PrefixInput
        ref={input}
        prefix={storeDomain}
        name="slug"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        required
        value={slug}
        onBlur={() => setBlurred(true)}
        onChange={(event) => setTyped(event.target.value.toLowerCase())}
      />
    </Field>
  );
}
