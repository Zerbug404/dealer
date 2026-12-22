import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { writeEmail } from "@/ui/email/layout";
import { samples } from "@/ui/email/samples";

/**
 * Development-only preview of the email design system: /dev/emails lists the examples,
 * ?name=new-order shows one, and &format=text its plain-text version.
 */
export function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") notFound();
  const { origin, searchParams } = request.nextUrl;
  const name = searchParams.get("name") ?? "";
  if (!Object.hasOwn(samples, name)) {
    const links = Object.keys(samples).map(
      (key) =>
        `<li><a href="?name=${key}">${key}</a> (<a href="?name=${key}&format=text">text</a>)</li>`,
    );
    return html(`<!doctype html><title>Emails</title><h1>Emails</h1><ul>${links.join("")}</ul>`);
  }
  const email = writeEmail(samples[name as keyof typeof samples], origin);
  return searchParams.get("format") === "text" ? new Response(email.text) : html(email.html);
}

function html(body: string): Response {
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
