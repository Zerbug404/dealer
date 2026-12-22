import { createHash, createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { appAddress, passwordSql, storedPassword } from "../../scripts/app-password.mjs";
import { projectOf, supabaseProjects } from "./supabase-projects.mjs";

const shown = (project: string, port = 6543) =>
  `postgresql://postgres.${project}:[YOUR-PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:${port}/postgres`;

test("the stored form matches the published SCRAM-SHA-256 example (RFC 7677)", () => {
  const salt = "W22ZaJ0SNY7soEsUEjb6gQ==";
  const keys = storedPassword("pencil", Buffer.from(salt, "base64")).split("$")[2]!;
  const [storedKey, serverKey] = keys.split(":").map((key) => Buffer.from(key, "base64"));
  const nonce = "rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0";
  const exchange = `n=user,r=rOprNGfwEbeRWgbNEkqO,r=${nonce},s=${salt},i=4096,c=biws,r=${nonce}`;
  const sign = (key: Buffer) => createHmac("sha256", key).update(exchange).digest();

  expect(sign(serverKey!).toString("base64")).toBe("6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=");
  // The proof a client sends hides its key; undoing that with the stored key must give it back.
  const proof = Buffer.from("dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=", "base64");
  const signature = sign(storedKey!);
  const clientKey = proof.map((byte, i) => byte ^ signature[i]!);
  expect(createHash("sha256").update(clientKey).digest("hex")).toBe(storedKey!.toString("hex"));
});

test("the SQL never contains the password, and is different every time", () => {
  expect(passwordSql("plain-text-word")).not.toContain("plain-text-word");
  expect(passwordSql("same")).not.toBe(passwordSql("same"));
});

test("makes the app's address for the same project", () => {
  for (const project of Object.values(supabaseProjects)) {
    const url = appAddress(` ${shown(project!)}\n`, "new_pass-word");
    expect(url.username).toBe(`dealer_app.${project}`);
    expect(url.password).toBe("new_pass-word");
    expect(url.pathname).toBe("/postgres");
    expect(projectOf(url.href)).toBe(project);
  }
});

test("refuses other projects, other ports, direct addresses and other text", () => {
  const { production } = supabaseProjects;
  for (const address of [
    shown("abcdefghijklmnopqrst"),
    shown(production, 5432),
    `postgresql://postgres:[YOUR-PASSWORD]@db.${production}.supabase.co:5432/postgres`,
    "not an address",
  ]) {
    expect(() => appAddress(address, "x")).toThrow("transaction pooler address (port 6543)");
  }
});
