"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { formatMoney, parseMoney } from "@/lib/money";
import {
  addLeftOut,
  addValue,
  leftOutCount,
  optionValues,
  removeOptionValues,
  removeValue,
  renameValue,
} from "@/modules/catalog/combinations";
import type { ProductDraft, VariantDraft } from "@/modules/catalog/product-draft";
import { maxOptionsPerProduct } from "@/modules/catalog/rules";
import { maxVariantsPerProduct } from "@/modules/catalog/validation";
import type { PriceListRow } from "@/modules/pricing/price-lists";
import { formatPercentOff, resolvePrices } from "@/modules/pricing/rules";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";
import { maxValueLength, OptionValues } from "./option-values";

type Options = Pick<ProductDraft, "optionNames" | "variants">;

type Props = {
  formId: string;
  fieldId: (path: string) => string;
  draft: ProductDraft;
  set: (change: Partial<ProductDraft>) => void;
  unit: string;
  priceLists: PriceListRow[];
  /** What the smallest order costs at a typed price. */
  smallestOrder: (price: string) => string | undefined;
  /** By path, such as "variants.0.sku". */
  errors: Record<string, string>;
  clearErrors: (matches: (path: string) => boolean) => void;
  /** What the newest version has instead, by "{variant key}.sku". */
  notes: Record<string, string>;
};

const count = (total: number) => `${total} ${total === 1 ? "combination" : "combinations"}`;

/**
 * SKU, price and stock. A product with options has its values typed once; every
 * combination of them is a row of one table.
 */
export function ProductVariants({
  formId,
  fieldId,
  draft,
  set,
  unit,
  priceLists,
  smallestOrder,
  errors,
  clearErrors,
  notes,
}: Props) {
  const { optionNames, variants } = draft;
  const hasOptions = optionNames.length > 0;
  const full = variants.length >= maxVariantsPerProduct;
  // Why a value was not added or renamed, by the option's place.
  const [problems, setProblems] = useState<Record<number, string | undefined>>({});
  // The last change that took something away, to undo until the next one like it.
  const [last, setLast] = useState<{ text: string; before: Options; prices: boolean }>();
  const undoButton = useRef<HTMLButtonElement>(null);
  const total = useRef<HTMLHeadingElement>(null);

  /**
   * Other variants, or another number of them: errors by place no longer fit. With
   * `text` it can be undone. The pressed button may be gone, so focus moves on.
   */
  function change(next: Options, text?: string, prices = false) {
    set(next);
    setProblems({});
    clearErrors((path) => path.startsWith("variants") || path.startsWith("optionNames"));
    setLast(text ? { text, before: { optionNames, variants }, prices } : undefined);
    if (text) requestAnimationFrame(() => undoButton.current?.focus());
  }

  /** Brings back what went. What was typed since then stays. */
  function undo({ before, prices }: NonNullable<typeof last>) {
    change({
      optionNames:
        optionNames.length === before.optionNames.length ? optionNames : before.optionNames,
      variants: before.variants.map((was) => {
        const now = variants.find((variant) => variant.key === was.key);
        return now ? { ...now, values: was.values, price: prices ? was.price : now.price } : was;
      }),
    });
    focusTotal();
  }
  const focusTotal = () => requestAnimationFrame(() => total.current?.focus());

  /** One variant's fields: what they hold, their errors and notes, and how to change them. */
  const accessTo = (variant: VariantDraft, index: number): VariantAccess => ({
    variant,
    fieldId: (path) => fieldId(`variants.${index}.${path}`),
    error: (path) => errors[`variants.${index}.${path}`],
    note: (path) => notes[`${variant.key}.${path}`],
    onChange: (path, next) => {
      clearErrors((item) => item === `variants.${index}.${path}`);
      set({
        variants: variants.map((item) => (item === variant ? { ...item, ...next } : item)),
      });
    },
  });

  /** Returns the values that were refused, except those that are there already. */
  function addValues(index: number, values: string[]): string[] {
    let next = variants;
    const reasons: string[] = [];
    const refused: string[] = [];
    for (const value of values) {
      const result: ReturnType<typeof addValue> =
        value.length > maxValueLength
          ? { variants: next, problem: `Use ${maxValueLength} characters or fewer for a value.` }
          : addValue(next, index, value);
      next = result.variants;
      if (result.problem) reasons.push(result.problem);
      if (result.problem && !result.duplicate) refused.push(value);
    }
    if (next !== variants) change({ optionNames, variants: next });
    const others = reasons.length - 1;
    setProblems({
      [index]: others > 0 ? `${reasons[0]} ${others} more not added.` : reasons[0],
    });
    return refused;
  }

  function rename(index: number, from: string, to: string) {
    const result = renameValue(variants, index, from, to);
    if (result.problem) return setProblems({ [index]: result.problem });
    change({ optionNames, variants: result.variants });
  }

  /** Says how many combinations went, when some did. */
  function takeAway(next: Options, what: string) {
    const gone = variants.length - next.variants.length;
    change(next, gone > 0 ? `${what} removed, with ${count(gone)}.` : `${what} removed.`);
  }

  function removeOption(index: number) {
    takeAway(
      {
        optionNames: optionNames.filter((_, i) => i !== index),
        variants: removeOptionValues(variants, index),
      },
      optionNames[index]!.trim() || `Option ${index + 1}`,
    );
  }

  function addOption() {
    change({
      optionNames: [
        ...optionNames,
        optionNames.length === 0
          ? "Size"
          : optionNames.some((option) => option.trim().toLowerCase() === "colour")
            ? "Style"
            : "Colour",
      ],
      variants: variants.map((variant) => ({ ...variant, values: [...variant.values, ""] })),
    });
  }

  // The first price typed, offered for the rest while they differ.
  const firstPrice = variants.find((variant) => parseMoney(variant.price) !== null)?.price;
  const samePrice =
    hasOptions && firstPrice && variants.some((variant) => variant.price !== firstPrice)
      ? formatMoney(parseMoney(firstPrice)!)
      : null;
  const leftOut = hasOptions && !full ? leftOutCount(variants) : 0;
  const single = variants[0];

  return (
    <section className="flex flex-col gap-4" aria-labelledby={`${formId}-variants`}>
      <div className="flex flex-col gap-1">
        <h3 id={`${formId}-variants`} className="text-body font-semibold text-text">
          {hasOptions ? "Options" : "SKU, price and stock"}
        </h3>
        <p className="text-small text-text-secondary">
          Retail prices in Rs, for one {unit}. Leave stock empty if you do not track it.
          {hasOptions ? " An empty SKU is made from the name." : null}
        </p>
      </div>
      <Checkbox
        id={fieldId("hasOptions")}
        label="This product has options"
        description={
          hasOptions && variants.length > 1
            ? `Unticking keeps only the first combination. The other ${variants.length - 1} are removed when you save.`
            : "For example sizes or colours, each with its own SKU and price."
        }
        checked={hasOptions}
        aria-describedby={[
          `${fieldId("hasOptions")}-description`,
          ...(notes.optionNames ? [fieldId("optionNames-note")] : []),
        ].join(" ")}
        onChange={(event) =>
          event.target.checked
            ? addOption()
            : takeAway(
                {
                  optionNames: [],
                  variants: variants.slice(0, 1).map((variant) => ({ ...variant, values: [] })),
                },
                "Options",
              )
        }
      />
      {notes.optionNames ? (
        <p
          id={fieldId("optionNames-note")}
          className="text-small font-medium wrap-anywhere text-warning"
        >
          Options: {notes.optionNames}
        </p>
      ) : null}

      {optionNames.map((option, index) => {
        const label = option.trim() || `Option ${index + 1}`;
        const values = optionValues(variants, index);
        return (
          <div
            key={index}
            role="group"
            aria-label={label}
            className="flex flex-col gap-4 rounded-lg border border-border p-4 sm:flex-row"
          >
            <div className="flex items-start gap-2 sm:w-1/3">
              <Field
                id={fieldId(`optionNames.${index}`)}
                label={`Option ${index + 1}`}
                error={errors[`optionNames.${index}`]}
                note={notes[`optionNames.${index}`]}
                className="flex-1"
              >
                <Input
                  value={option}
                  onChange={(event) => {
                    clearErrors((path) => path === `optionNames.${index}`);
                    set({
                      optionNames: optionNames.map((item, i) =>
                        i === index ? event.target.value : item,
                      ),
                    });
                  }}
                  maxLength={30}
                />
              </Field>
              <Button
                variant="ghost"
                aria-label={`Remove option ${label}`}
                // Beside the input, under the label's line.
                className="mt-7 w-touch px-0 sm:w-10"
                onClick={() => removeOption(index)}
              >
                <Trash2 aria-hidden strokeWidth={1.5} />
              </Button>
            </div>
            <Field
              id={fieldId(`values.${index}`)}
              label={`${label} values`}
              hint="Press Enter after each one, or paste a list with commas."
              className="min-w-0 flex-1"
              live
              error={
                problems[index] ??
                (values.length === 0 ? errors[`variants.0.options.${option.trim()}`] : undefined)
              }
            >
              <OptionValues
                option={label}
                values={values}
                onAdd={(added) => addValues(index, added)}
                onRename={(from, to) => rename(index, from, to)}
                onRemove={(value) =>
                  takeAway({ optionNames, variants: removeValue(variants, index, value) }, value)
                }
              />
            </Field>
          </div>
        );
      })}
      {hasOptions && optionNames.length < maxOptionsPerProduct ? (
        <Button variant="secondary" className="self-start" onClick={addOption}>
          <Plus aria-hidden strokeWidth={1.5} />
          Add another option
        </Button>
      ) : null}

      <div role="status" className={last ? "rounded-md bg-muted px-4 py-3" : "sr-only"}>
        {last ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-body wrap-anywhere text-text">{last.text}</p>
            <Button variant="secondary" ref={undoButton} onClick={() => undo(last)}>
              Undo
            </Button>
          </div>
        ) : null}
      </div>

      {hasOptions ? (
        <div className="flex flex-col gap-3">
          <div className="flex min-h-touch flex-wrap items-center justify-between gap-3 sm:min-h-10">
            <h4
              ref={total}
              tabIndex={-1}
              className="text-body font-semibold text-text"
              aria-live="polite"
            >
              {count(variants.length)}
            </h4>
            {samePrice ? (
              <Button
                variant="secondary"
                onClick={() =>
                  change(
                    {
                      optionNames,
                      variants: variants.map((variant) => ({ ...variant, price: firstPrice! })),
                    },
                    `Every combination now costs ${samePrice}.`,
                    true,
                  )
                }
              >
                Use {samePrice} for all
              </Button>
            ) : null}
          </div>
          <div>
            <div
              aria-hidden
              className="grid grid-cols-12 gap-2 border-b border-border pb-2 text-small text-text-secondary max-sm:hidden"
            >
              <span className="col-span-3">Combination</span>
              <span className="col-span-2">Price (Rs)</span>
              <span className="col-span-2">Stock</span>
              <span className="col-span-3">SKU</span>
            </div>
            <ol className="divide-y divide-border">
              {variants.map((variant, index) => (
                <Row
                  key={variant.key}
                  access={accessTo(variant, index)}
                  title={combinationName(variant, index)}
                  options={optionNames.map((option, i) => ({
                    name: option.trim() || `Option ${i + 1}`,
                    path: `options.${option.trim()}`,
                    values: optionValues(variants, i),
                  }))}
                  unit={unit}
                  priceLists={priceLists}
                  smallestOrder={smallestOrder(variant.price)}
                  onRemove={
                    variants.length > 1
                      ? () =>
                          change(
                            { optionNames, variants: variants.filter((item) => item !== variant) },
                            `${combinationName(variant, index)} removed.`,
                          )
                      : undefined
                  }
                />
              ))}
            </ol>
          </div>
          <p className="text-small text-text-secondary">
            {priceLists.length > 0
              ? "More has the barcode, low stock level and price lists."
              : "More has the barcode and low stock level."}
          </p>
          {leftOut > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-small text-text-secondary">
                {count(leftOut)} of these values {leftOut === 1 ? "is" : "are"} not sold.
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  change({ optionNames, variants: addLeftOut(variants) });
                  focusTotal();
                }}
              >
                <Plus aria-hidden strokeWidth={1.5} />
                {leftOut === 1 ? "Add it" : "Add them"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : single ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <VariantInput
              {...accessTo(single, 0)}
              field="sku"
              label="SKU"
              hint="Made from the name if left empty"
            />
            <VariantInput
              {...accessTo(single, 0)}
              field="barcode"
              label="Barcode"
              hint="Optional"
            />
            <VariantInput
              {...accessTo(single, 0)}
              field="price"
              label={`Price for one ${unit} (Rs)`}
              hint={smallestOrder(single.price)}
              live
            />
            <VariantInput {...accessTo(single, 0)} field="stock" label="Stock" hint="Optional" />
            <VariantInput
              {...accessTo(single, 0)}
              field="low"
              label="Low stock at"
              hint="Optional"
            />
          </div>
          {priceLists.length > 0 ? (
            <ListPrices {...accessTo(single, 0)} lists={priceLists} unit={unit} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const combinationName = (variant: VariantDraft, index: number) =>
  variant.values.filter((value) => value.trim()).join(" / ") || `Combination ${index + 1}`;

type VariantAccess = {
  variant: VariantDraft;
  fieldId: (path: string) => string;
  error: (path: string) => string | undefined;
  note: (path: string) => string | undefined;
  onChange: (path: string, next: Partial<VariantDraft>) => void;
};

type TextField = "sku" | "barcode" | "price" | "stock" | "low";
/** Where the server's checks name each field. */
const paths: Record<TextField, string> = {
  sku: "sku",
  barcode: "barcode",
  price: "retailPrice",
  stock: "stockQty",
  low: "lowStockLevel",
};
const inputProps: Record<TextField, ComponentProps<typeof Input>> = {
  sku: { className: "font-mono", maxLength: 64 },
  barcode: { maxLength: 64 },
  price: { inputMode: "decimal", className: "tabular-nums" },
  stock: { inputMode: "numeric", className: "tabular-nums" },
  low: { inputMode: "numeric", className: "tabular-nums" },
};

/** One text field of a variant. */
function VariantInput({
  variant,
  fieldId,
  error,
  note,
  onChange,
  field,
  placeholder,
  ...rest
}: VariantAccess & {
  field: TextField;
  label: string;
  hint?: string;
  live?: boolean;
  placeholder?: string;
  className?: string;
  labelClassName?: string;
}) {
  const path = paths[field];
  return (
    <Field {...rest} id={fieldId(path)} error={error(path)} note={note(field)}>
      <Input
        {...inputProps[field]}
        placeholder={placeholder}
        value={variant[field]}
        onChange={(event) => onChange(path, { [field]: event.target.value })}
      />
    </Field>
  );
}

/** One combination: price, stock and SKU in the table, the rest behind More. */
function Row({
  access,
  title,
  options,
  unit,
  priceLists,
  smallestOrder,
  onRemove,
}: {
  access: VariantAccess;
  title: string;
  options: { name: string; path: string; values: string[] }[];
  unit: string;
  priceLists: PriceListRow[];
  smallestOrder: string | undefined;
  onRemove: (() => void) | undefined;
}) {
  const { variant, fieldId, error, note, onChange } = access;
  const [asked, setAsked] = useState(false);
  // What needs a look is never left behind More.
  const hidden = ["barcode", "low", ...priceLists.map((list) => `prices.${list.id}`)];
  const needed = error(paths.low) || hidden.some((path) => note(path) || error(path));
  // Stays open while the person corrects it.
  if (needed && !asked) setAsked(true);
  const open = asked || Boolean(needed);
  const label = "sm:sr-only";
  // After joining two versions of a product a variant can miss a value the others have.
  const missing = options.flatMap((option, index) =>
    option.values.length > 0 && !variant.values[index]?.trim() ? [{ ...option, index }] : [],
  );
  return (
    <li>
      <div role="group" aria-labelledby={fieldId("title")} className="flex flex-col gap-3 py-3">
        <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-12 sm:gap-2">
          <span
            id={fieldId("title")}
            className="self-center text-body font-medium wrap-anywhere text-text sm:col-span-3"
          >
            {title}
          </span>
          <Button
            variant="ghost-brand"
            aria-expanded={open}
            aria-label={`${open ? "Less" : "More"} for ${title}`}
            className={cn(
              "justify-self-end sm:order-last sm:col-span-2",
              needed ? "invisible" : null,
            )}
            onClick={() => setAsked(!open)}
          >
            {open ? "Less" : "More"}
          </Button>
          <VariantInput
            {...access}
            field="price"
            label="Price (Rs)"
            className="sm:col-span-2"
            labelClassName={label}
          />
          <VariantInput
            {...access}
            field="stock"
            label="Stock"
            className="sm:col-span-2"
            labelClassName={label}
          />
          <VariantInput
            {...access}
            field="sku"
            label="SKU"
            placeholder="Automatic"
            className="col-span-2 sm:col-span-3"
            labelClassName={label}
          />
        </div>
        {missing.map(({ name, path, values, index }) => (
          <Field key={index} id={fieldId(path)} label={name} error={error(path)}>
            <Select
              value=""
              onChange={(event) =>
                onChange(path, {
                  values: variant.values.map((value, i) =>
                    i === index ? event.target.value : value,
                  ),
                })
              }
            >
              <option value="" disabled>
                Choose
              </option>
              {values.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </Select>
          </Field>
        ))}
        {error("options") ? <p className="text-small text-danger">{error("options")}</p> : null}
        {options.map((option, index) =>
          note(`option${index}`) ? (
            <p key={index} className="text-small font-medium wrap-anywhere text-warning">
              {option.name}: {note(`option${index}`)}
            </p>
          ) : null,
        )}
        <p aria-live="polite" className="text-small text-text-secondary empty:hidden">
          {smallestOrder}
        </p>
        {open ? (
          <div className="flex flex-col gap-4 rounded-md bg-bg p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <VariantInput {...access} field="barcode" label="Barcode" hint="Optional" />
              <VariantInput {...access} field="low" label="Low stock at" hint="Optional" />
            </div>
            {priceLists.length > 0 ? (
              <ListPrices {...access} lists={priceLists} unit={unit} />
            ) : null}
            {onRemove ? (
              <Button variant="ghost-danger" className="self-start" onClick={onRemove}>
                <Trash2 aria-hidden strokeWidth={1.5} />
                Remove this combination
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** The hint under an empty price list field: what the buyer sees without an entered price. */
function ruleHint(list: PriceListRow, retailText: string) {
  const rule =
    list.percentOffBp === null ? "Retail" : `${formatPercentOff(list.percentOffBp)} off Retail`;
  const retail = retailText.trim() === "" ? null : parseMoney(retailText);
  const resolved =
    retail === null
      ? undefined
      : resolvePrices(list, [{ id: "draft", retailPrice: retail }], new Map()).get("draft");
  return resolved
    ? `Leave empty to use ${rule}, ${formatMoney(resolved.price)}.`
    : `Leave empty to use ${rule}.`;
}

/** One price field per price list for a variant. Empty fields use the list's rule. */
function ListPrices({
  lists,
  unit,
  variant,
  fieldId,
  error,
  note,
  onChange,
}: VariantAccess & { lists: PriceListRow[]; unit: string }) {
  return (
    <fieldset className="border-t border-border pt-4">
      <legend className="float-left mb-3 w-full text-body font-semibold text-text">
        Price lists, for one {unit}
      </legend>
      <div className="clear-left grid gap-4 sm:grid-cols-2">
        {lists.map((list) => {
          const text = variant.prices[list.id] ?? "";
          return (
            <Field
              key={list.id}
              id={fieldId(`prices.${list.id}`)}
              label={`${list.name} (Rs)`}
              hint={text.trim() === "" ? ruleHint(list, variant.price) : undefined}
              error={error(`prices.${list.id}`)}
              note={note(`prices.${list.id}`)}
            >
              <Input
                inputMode="decimal"
                className="tabular-nums"
                value={text}
                onChange={(event) =>
                  onChange(`prices.${list.id}`, {
                    prices: { ...variant.prices, [list.id]: event.target.value },
                  })
                }
              />
            </Field>
          );
        })}
      </div>
    </fieldset>
  );
}
