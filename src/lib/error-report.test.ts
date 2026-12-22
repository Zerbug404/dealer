import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { cleanEvent, cleanMessage } from "./error-report";

const token = "a".repeat(20) + "B-_3".repeat(6);

describe("cleanMessage", () => {
  it.each([
    [
      'Failed query: select * from app.submit_order($1, $2)\nparams: nimal,{"name":"Nimal"}\nmore',
      "Failed query: select * from app.submit_order($1, $2)\nparams: [removed]",
    ],
    [
      'duplicate key value violates unique constraint "bills_order_id_key"',
      'duplicate key value violates unique constraint "bills_order_id_key"',
    ],
    [
      'invalid input syntax for type uuid: "Nimal Perera"',
      'invalid input syntax for type uuid: "[text]"',
    ],
    ["Could not reach nimal@example.com", "Could not reach [email]"],
    ["Bad number +94 77 123 4567 or 0771234567", "Bad number [number] or [number]"],
    [`No page at /o/${token}/bill`, "No page at /o/[token]/bill"],
    ["No page at /invite/abc", "No page at /invite/[token]"],
    [`Token ${token} failed`, "Token [id] failed"],
    ['invalid input syntax for type uuid: "nimal"', 'invalid input syntax for type uuid: "[text]"'],
    [
      "Cannot read properties of undefined (reading 'price')",
      "Cannot read properties of undefined (reading 'price')",
    ],
    ["Can't find 'Nimal Perera' or `nimal`", 'Can\'t find "[text]" or "[text]"'],
    [`Unexpected token 'N', "{"name":"Nimal"" is not valid JSON`, "[text] is not valid JSON"],
    ["Failed /customers?q=Nimal+Perera&phone=077 now", "Failed /customers now"],
    ["Key (name)=(Nimal Perera) already exists.", "Key (name)=([text]) already exists."],
    ["Total Rs 12,990.00 is wrong", "Total Rs [amount] is wrong"],
    ["Bad number 077 123 (4567)", "Bad number [number])"],
    ["Order 12 has 3 lines", "Order 12 has 3 lines"],
  ])("cleans %j", (text, expected) => {
    expect(cleanMessage(text)).toBe(expected);
  });

  it("is never long", () => {
    expect(cleanMessage("word ".repeat(500))).toHaveLength(500);
  });
});

describe("cleanEvent", () => {
  const personal = "Nimal Perera";
  const event = {
    type: undefined,
    event_id: "e1",
    environment: "production",
    level: "error",
    server_name: "host",
    user: { ip_address: "203.0.113.9", username: personal },
    request: {
      url: `https://www.dealer.lk/o/${token}`,
      headers: { cookie: "session=1" },
      data: { name: personal },
    },
    breadcrumbs: [{ message: personal }],
    extra: { arguments: [personal] },
    tags: { customer: personal },
    contexts: {
      nextjs: { request_path: `/o/${token}`, router_path: "/o/[token]" },
      device: { name: "host" },
    },
    exception: {
      values: [
        {
          type: "Error",
          value: "No answer",
          mechanism: { type: "generic", handled: false, data: { name: personal } },
          stacktrace: {
            frames: [
              {
                filename: `https://www.dealer.lk/o/${token}?name=Nimal`,
                function: "submit",
                lineno: 4,
                vars: { name: personal },
              },
            ],
          },
        },
      ],
    },
  } as ErrorEvent;

  it("keeps what is needed to find the fault, and nothing about a person", () => {
    const cleaned = JSON.stringify(cleanEvent(event, "123456789"));
    expect(cleaned).not.toContain("Nimal");
    expect(cleaned).not.toContain(token);
    expect(cleaned).not.toMatch(/203\.0\.113\.9|cookie|server_name|request_path/);
    expect(JSON.parse(cleaned)).toMatchObject({
      environment: "production",
      transaction: "/o/[token]",
      tags: { route: "/o/[token]", reference: "123456789" },
      exception: {
        values: [
          {
            type: "Error",
            value: "No answer",
            stacktrace: {
              frames: [
                { filename: "https://www.dealer.lk/o/[token]", function: "submit", lineno: 4 },
              ],
            },
          },
        ],
      },
    });
  });

  it("says which of our actions failed", () => {
    const tagged = { ...event, tags: { where: "saveProductAction failed" } };
    expect(cleanEvent(tagged).tags).toMatchObject({ where: "saveProductAction failed" });
  });

  it("replaces an error name that is not one", () => {
    const named = { ...event, exception: { values: [{ type: "Order for Nimal: 077-1" }] } };
    expect(cleanEvent(named).exception?.values?.[0]?.type).toBe("Error");
  });

  it("leaves out a reference that is not one", () => {
    expect(cleanEvent(event, personal).tags).toEqual({ route: "/o/[token]" });
    expect(cleanEvent(event).tags).toEqual({ route: "/o/[token]" });
  });
});
