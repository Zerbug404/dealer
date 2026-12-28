import { sql, type SQL } from "drizzle-orm";
import { likePattern } from "./rules";

// How a store search matches products (docs/decisions/0035-store-search-matching.md).

/** A code (SKU or barcode) without the marks people leave out or add when typing it. */
export function codeKey(text: string): string {
  return text.toLowerCase().replace(/[-_./\s]/g, "");
}

/** Words past this are ignored, so a long search cannot make the database work harder. */
const maxWords = 12;

/** The words of a search, in lower case and once each. A lone hyphen or dot between words is not one of them. */
export function searchWords(search: string): string[] {
  const words = [
    ...new Set(
      search
        .normalize("NFC")
        .toLowerCase()
        .split(/\s+/)
        .filter((word) => word !== ""),
    ),
  ];
  const meaningful = words.filter((word) => codeKey(word) !== "");
  return (meaningful.length > 0 ? meaningful : words).slice(0, maxWords);
}

/** Shorter words match a SKU only as it is written, so "12" does not find "A1-20". */
const minLooseCode = 3;

const codeKeySql = (column: SQL) => sql`translate(lower(${column}), E'-_./ \t\n', '')`;

/**
 * The pieces a product query needs for a search, for products as `p`: a join that
 * gathers a product's searchable text once, the condition, and how well it matches
 * (0 for its exact SKU or barcode, 1 for every word in the name, else 2).
 */
export function storeSearch(search: string): { join: SQL; where: SQL; rank: SQL } | null {
  const words = searchWords(search);
  if (words.length === 0) return null;
  const join = sql`cross join lateral (
      select normalize(concat_ws(E'\n', p.name, p.brand,
          (select c.name from categories c
            where c.business_id = p.business_id and c.id = p.category_id),
          string_agg(concat_ws(E'\n', s.sku,
            (select string_agg(o.value, E'\n') from jsonb_each_text(s.options) o)), E'\n')
        )) as words,
        string_agg(${codeKeySql(sql`s.sku`)}, E'\n') as skus,
        array_agg(${codeKeySql(sql`s.sku`)}) || array_agg(${codeKeySql(sql`s.barcode`)}) as codes
      from product_variants s
      where s.business_id = p.business_id and s.product_id = p.id
    ) found`;
  const everyWord = words.map((word) => {
    const key = codeKey(word);
    const ways = [sql`found.words ilike ${likePattern(word)}`];
    if (key.length >= minLooseCode) {
      ways.push(sql`found.skus like ${likePattern(key)}`);
      // A barcode counts only when it is complete.
      ways.push(sql`${key} = any (found.codes)`);
    }
    return sql`(${sql.join(ways, sql` or `)})`;
  });
  const whole = codeKey(search.normalize("NFC"));
  const exact = whole === "" ? sql`false` : sql`${whole} = any (found.codes)`;
  const inName = sql.join(
    words.map((word) => sql`normalize(p.name) ilike ${likePattern(word)}`),
    sql` and `,
  );
  return {
    join,
    where: sql`(${exact} or (${sql.join(everyWord, sql` and `)}))`,
    rank: sql`case when ${exact} then 0 when ${inName} then 1 else 2 end`,
  };
}
