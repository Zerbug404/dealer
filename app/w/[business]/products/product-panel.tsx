"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type Ref,
} from "react";
import { formatMoney, parseMoney } from "@/lib/money";
import { saveProductAction } from "@/modules/catalog/actions";
import {
  describeChanges,
  draftOf,
  emptyVariant,
  mergeDrafts,
  sameDraft,
  valuesOf,
  type MergedDraft,
  type Names,
  type ProductDraft,
  type VariantDraft,
} from "@/modules/catalog/product-draft";
import type { EditableProduct } from "@/modules/catalog/products";
import type { CategoryOption } from "@/modules/catalog/queries";
import type { PriceListRow } from "@/modules/pricing/price-lists";
import { formatPercentOff, resolvePrices } from "@/modules/pricing/rules";
import { generateSku, maxOptionsPerProduct, parseWholeNumber } from "@/modules/catalog/rules";
import { suggestedUnit, unitName } from "@/modules/catalog/units";
import { fieldErrors, maxVariantsPerProduct, productInput } from "@/modules/catalog/validation";
import { smallestOrderLine } from "@/modules/storefront/price-lines";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Dialog, DialogClose, DialogContent, SidePanelContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";
import { ProductImages } from "./product-images";
import { UnitOptions } from "./unit-options";

type PanelProps = {
  slug: string;
  product: EditableProduct | null;
  categories: CategoryOption[];
  /** The business's price lists besides Retail. */
  priceLists: PriceListRow[];
  /** Where to go when the panel closes: the list with its filters. */
  closeHref: string;
};

/** Side panel to add a product or edit one, with its variants. */
export function ProductPanel({ slug, product, categories, priceLists, closeHref }: PanelProps) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // A new object each time, so the same message takes focus again.
  const [focusOn, setFocusOn] = useState<{ message: "error" | "notice" } | null>(null);

  /** Shows errors and moves focus to the first field that has one. */
  function showErrors(next: Record<string, string>, message: string) {
    setErrors(next);
    setFormError(message);
    setFocusOn({ message: "error" });
  }

  // The version the form was opened with. The product prop moves on whenever the
  // page refreshes (after adding a photo, say); this moves only with the form.
  const [opened, setOpened] = useState(product);
  const [draft, setDraft] = useState<ProductDraft>(() => draftOf(product));
  const set = (change: Partial<ProductDraft>) => setDraft((current) => ({ ...current, ...change }));
  const { optionNames, variants } = draft;
  const setVariants = (next: (current: VariantDraft[]) => VariantDraft[]) =>
    setDraft((current) => ({ ...current, variants: next(current.variants) }));
  // A category deleted meanwhile is no longer in the list, so the field shows none.
  const categoryId = categories.some((category) => category.id === draft.categoryId)
    ? draft.categoryId
    : "";

  // The newest version, after a save was refused because the product changed.
  const [latest, setLatest] = useState<EditableProduct | null>(null);
  // What the newest version has instead, by field, after its values were taken over.
  const [merged, setMerged] = useState<MergedDraft | null>(null);
  const notes = merged?.notes ?? {};
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = () => setFocusOn({ message: "notice" });

  // Set together with the message it points to, so focus moves once that message is on the
  // page. The next frame can be too early on a slow phone.
  useLayoutEffect(() => {
    if (!focusOn) return;
    const field =
      focusOn.message === "error"
        ? formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
        : null;
    (field ?? (focusOn.message === "error" ? errorRef : noticeRef).current)?.focus();
  }, [focusOn]);

  const names: Names = {
    // A category or list deleted meanwhile keeps its name for the message.
    categories: useKeptNames(categories),
    priceLists: useKeptNames(priceLists),
  };

  const unit = unitName(draft.unit);
  /** The whole word to offer when the unit is a short form, such as "pcs". */
  const fullUnit = suggestedUnit(draft.unit);
  /** What the smallest order costs at a typed price, once the numbers can be read. */
  function smallestOrder(price: string): string | undefined {
    const cents = price.trim() === "" ? null : parseMoney(price);
    const packSize = parseWholeNumber(draft.packSize);
    const minOrderQty = parseWholeNumber(draft.minOrderQty);
    if (cents === null || !packSize || !minOrderQty) return undefined;
    return smallestOrderLine({ unit, packSize, minOrderQty }, cents) ?? undefined;
  }

  const typed = !sameDraft(draft, draftOf(opened));
  const [discarding, setDiscarding] = useState(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  // Where the person was when asked, to go back to with Keep editing.
  const askedFrom = useRef<Element | null>(null);
  useEffect(() => {
    if (!typed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [typed]);

  const hasOptions = optionNames.length > 0;

  const clearError = (path: string) =>
    setErrors((current) => {
      if (!(path in current)) return current;
      const { [path]: _cleared, ...rest } = current;
      void _cleared;
      return rest;
    });

  const close = () => router.replace(closeHref, { scroll: false });
  /** Outside click, Escape, X and Cancel: asks first when something was typed. */
  const requestClose = () => {
    if (!typed) return close();
    askedFrom.current = document.activeElement;
    setDiscarding(true);
  };

  /** The newest values, with the person's edits on top, to check and save. */
  function takeNewestVersion() {
    if (!latest) return;
    const next = mergeDrafts(draftOf(opened), draft, draftOf(latest), names);
    setOpened(latest);
    setLatest(null);
    setDraft(next.draft);
    setMerged(next);
    setErrors({});
    setFormError(null);
    focusNotice();
  }

  const updateVariant = (key: string, change: Partial<VariantDraft>) =>
    setVariants((current) =>
      current.map((variant) => (variant.key === key ? { ...variant, ...change } : variant)),
    );

  function renameOption(index: number, next: string) {
    set({ optionNames: optionNames.map((item, i) => (i === index ? next : item)) });
  }

  function removeOption(index: number) {
    const remaining = optionNames.filter((_, i) => i !== index);
    set({ optionNames: remaining });
    setVariants((current) => {
      const next = current.map((variant) => ({
        ...variant,
        values: variant.values.filter((_, i) => i !== index),
      }));
      // Without options a product has exactly one variant.
      return remaining.length === 0 ? next.slice(0, 1) : next;
    });
  }

  function addOption() {
    set({
      optionNames: [...optionNames, optionNames.includes("Colour") ? "Style" : "Colour"],
    });
    setVariants((current) =>
      current.map((variant) => ({ ...variant, values: [...variant.values, ""] })),
    );
  }

  function toggleOptions(on: boolean) {
    set({ optionNames: on ? ["Size"] : [] });
    setVariants((current) =>
      (on ? current : current.slice(0, 1)).map((variant) => ({
        ...variant,
        values: on ? [""] : [],
      })),
    );
  }

  function submit() {
    setFormError(null);
    // An empty SKU is made from the name and options, so the person sees it.
    const { name } = draft;
    const filled = variants.map((variant) =>
      variant.sku.trim() || !name.trim()
        ? variant
        : { ...variant, sku: generateSku(name, variant.values) },
    );
    setVariants(() => filled);
    // The draft keeps a deleted category, so it is not taken for the person's choice.
    const values = valuesOf(
      { ...draft, categoryId, variants: filled },
      priceLists.map((list) => list.id),
    );
    const parsed = productInput.safeParse(values);
    if (!parsed.success) {
      const found = fieldErrors(parsed.error);
      // Without a name there is nothing to make a SKU from; ask for the name only.
      if (!name.trim()) {
        filled.forEach((variant, index) => {
          if (!variant.sku.trim()) delete found[`variants.${index}.sku`];
        });
      }
      showErrors(found, "Check the highlighted fields.");
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await saveProductAction(
        slug,
        product?.id ?? null,
        parsed.data,
        opened?.version ?? null,
      ).catch(() => null);
      if (!result) {
        showErrors(
          {},
          product
            ? "No answer came back, so this may not be saved. Check your connection and save again."
            : "No answer came back, so this may already be added. Check your product list before you save again.",
        );
      } else if (!result.ok && result.latest) {
        setMerged(null);
        setLatest(result.latest);
        focusNotice();
      } else if (result.ok) {
        toast({ tone: "success", title: product ? "Product saved" : "Product added" });
        close();
      } else {
        showErrors(result.fieldErrors ?? {}, result.error);
      }
    });
  }

  const fieldId = (path: string) => `${formId}-${path.replace(/\./g, "-")}`;
  const variantError = (index: number, field: string) => errors[`variants.${index}.${field}`];

  return (
    <Dialog open onOpenChange={(open) => (open ? null : requestClose())}>
      <SidePanelContent
        title={product ? "Edit product" : "Add product"}
        description={product ? product.name : "Details, options and Retail prices."}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" form={formId} disabled={pending}>
              {pending ? "Saving" : product ? "Save product" : "Add product"}
            </Button>
          </>
        }
      >
        <form
          ref={formRef}
          id={formId}
          noValidate
          className="flex flex-col gap-8"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {latest ? (
            <ChangedNotice
              ref={noticeRef}
              changes={describeChanges(draftOf(opened), draftOf(latest), names)}
              onUseNewest={takeNewestVersion}
            />
          ) : merged ? (
            <div
              ref={noticeRef}
              tabIndex={-1}
              role="status"
              className="flex flex-col gap-2 rounded-md bg-warning-bg px-4 py-3 text-body text-text"
            >
              <p>
                This is the newest version with your edits.{" "}
                {merged.marked.length > 0
                  ? "These fields changed there too. Check them, then save."
                  : "Check it, then save."}
              </p>
              <ShortList items={merged.marked} />
              {merged.remarks.map((remark) => (
                <p key={remark}>{remark}</p>
              ))}
            </div>
          ) : null}
          {formError ? (
            <p
              ref={errorRef}
              role="alert"
              tabIndex={-1}
              className="rounded-md bg-danger-bg px-4 py-3 text-body text-danger"
            >
              {formError}
              {errors.variants ? ` ${errors.variants}` : null}
            </p>
          ) : null}

          <section className="flex flex-col gap-4" aria-labelledby={`${formId}-details`}>
            <h3 id={`${formId}-details`} className="text-body font-semibold text-text">
              Details
            </h3>
            <Field id={fieldId("name")} label="Name" error={errors.name} note={notes.name}>
              <Input
                value={draft.name}
                onChange={(event) => {
                  clearError("name");
                  set({ name: event.target.value });
                }}
                maxLength={200}
              />
            </Field>
            <Field
              id={fieldId("description")}
              label="Description"
              hint="Optional"
              error={errors.description}
              note={notes.description}
            >
              <Textarea
                value={draft.description}
                onChange={(event) => {
                  clearError("description");
                  set({ description: event.target.value });
                }}
                maxLength={5000}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id={fieldId("categoryId")}
                label="Category"
                error={errors.categoryId}
                note={notes.categoryId}
              >
                <Select
                  value={categoryId}
                  onChange={(event) => {
                    clearError("categoryId");
                    set({ categoryId: event.target.value });
                  }}
                >
                  <option value="">No category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id={fieldId("brand")}
                label="Brand"
                hint="Optional"
                error={errors.brand}
                note={notes.brand}
              >
                <Input
                  value={draft.brand}
                  onChange={(event) => {
                    clearError("brand");
                    set({ brand: event.target.value });
                  }}
                  maxLength={80}
                />
              </Field>
              <Field
                id={fieldId("unit")}
                label="Unit"
                hint="What one price buys. Stock, pack size and minimum order count it too."
                error={errors.unit}
                note={notes.unit}
              >
                <Input
                  list={fieldId("units")}
                  value={draft.unit}
                  onChange={(event) => {
                    clearError("unit");
                    set({ unit: event.target.value });
                  }}
                  maxLength={20}
                />
              </Field>
              <UnitOptions id={fieldId("units")} />
              <Field
                id={fieldId("tag")}
                label="Tag"
                hint="Optional, such as New"
                error={errors.tag}
                note={notes.tag}
              >
                <Input
                  value={draft.tag}
                  onChange={(event) => {
                    clearError("tag");
                    set({ tag: event.target.value });
                  }}
                  maxLength={40}
                />
              </Field>
              <Field
                id={fieldId("packSize")}
                label="Pack size"
                error={errors.packSize}
                note={notes.packSize}
              >
                <Input
                  inputMode="numeric"
                  value={draft.packSize}
                  onChange={(event) => {
                    clearError("packSize");
                    set({ packSize: event.target.value });
                  }}
                />
              </Field>
              <Field
                id={fieldId("minOrderQty")}
                label="Minimum order"
                error={errors.minOrderQty}
                note={notes.minOrderQty}
              >
                <Input
                  inputMode="numeric"
                  value={draft.minOrderQty}
                  onChange={(event) => {
                    clearError("minOrderQty");
                    set({ minOrderQty: event.target.value });
                  }}
                />
              </Field>
              <Field
                id={fieldId("status")}
                label="Status"
                hint="Hidden products stay off your store"
              >
                <Select
                  value={draft.status}
                  onChange={(event) => set({ status: event.target.value as "active" | "hidden" })}
                >
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                </Select>
              </Field>
            </div>
            {fullUnit ? (
              <div
                role="status"
                className="flex flex-wrap items-center gap-3 rounded-md bg-muted px-4 py-3 text-body text-text"
              >
                <p className="flex-1">
                  Buyers will read “/ {draft.unit.trim()}” after the price. Use “{fullUnit}”
                  instead?
                </p>
                <Button variant="secondary" onClick={() => set({ unit: fullUnit })}>
                  Use {fullUnit}
                </Button>
              </div>
            ) : null}
            <Checkbox
              id={fieldId("featured")}
              label="Featured"
              description="Shown in the Featured section of your store home."
              checked={draft.featured}
              onChange={(event) => set({ featured: event.target.checked })}
            />
          </section>

          <section className="flex flex-col gap-4" aria-labelledby={`${formId}-variants`}>
            <div className="flex flex-col gap-1">
              <h3 id={`${formId}-variants`} className="text-body font-semibold text-text">
                {hasOptions ? "Variants" : "SKU, price and stock"}
              </h3>
              <p className="text-small text-text-secondary">
                Retail prices in Rs. Leave stock empty if you do not track it.
              </p>
            </div>
            <Checkbox
              id={fieldId("hasOptions")}
              label="This product has options"
              description={
                hasOptions && variants.length > 1
                  ? `Unticking keeps only the first variant. The other ${variants.length - 1} are removed when you save.`
                  : "For example sizes or colours, each with its own SKU and price."
              }
              checked={hasOptions}
              aria-describedby={[
                `${fieldId("hasOptions")}-description`,
                ...(notes.optionNames ? [fieldId("optionNames-note")] : []),
              ].join(" ")}
              onChange={(event) => toggleOptions(event.target.checked)}
            />
            {notes.optionNames ? (
              <p
                id={fieldId("optionNames-note")}
                className="text-small font-medium wrap-anywhere text-warning"
              >
                Options: {notes.optionNames}
              </p>
            ) : null}

            {hasOptions ? (
              <div className="flex flex-col gap-3">
                {optionNames.map((option, index) => (
                  <div key={index} className="flex items-end gap-2">
                    <Field
                      id={fieldId(`optionNames.${index}`)}
                      label={`Option ${index + 1}`}
                      error={errors[`optionNames.${index}`]}
                      note={notes[`optionNames.${index}`]}
                      className="flex-1"
                    >
                      <Input
                        value={option}
                        onChange={(event) => renameOption(index, event.target.value)}
                        maxLength={30}
                      />
                    </Field>
                    <Button
                      variant="ghost"
                      aria-label={`Remove option ${option || index + 1}`}
                      className="w-touch px-0 sm:w-10"
                      onClick={() => removeOption(index)}
                    >
                      <Trash2 aria-hidden strokeWidth={1.5} />
                    </Button>
                  </div>
                ))}
                {optionNames.length < maxOptionsPerProduct ? (
                  <Button variant="secondary" className="self-start" onClick={addOption}>
                    <Plus aria-hidden strokeWidth={1.5} />
                    Add another option
                  </Button>
                ) : null}
              </div>
            ) : null}

            <ol className="flex flex-col gap-3">
              {variants.map((variant, index) => {
                const label = hasOptions
                  ? variant.values.filter(Boolean).join(" / ") || `Variant ${index + 1}`
                  : null;
                return (
                  <li
                    key={variant.key}
                    className={
                      hasOptions
                        ? "flex flex-col gap-4 rounded-lg border border-border p-4"
                        : "flex flex-col gap-4"
                    }
                  >
                    {hasOptions ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body font-medium text-text">{label}</span>
                        {variants.length > 1 ? (
                          <Button
                            variant="ghost"
                            aria-label={`Remove ${label}`}
                            className="w-touch px-0 sm:w-10"
                            onClick={() =>
                              setVariants((current) =>
                                current.filter((item) => item.key !== variant.key),
                              )
                            }
                          >
                            <Trash2 aria-hidden strokeWidth={1.5} />
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="grid gap-4 sm:grid-cols-2">
                      {optionNames.map((option, optionIndex) => (
                        <Field
                          key={optionIndex}
                          id={fieldId(`variants.${index}.option${optionIndex}`)}
                          label={option || "Option"}
                          error={
                            variantError(index, `options.${option.trim()}`) ??
                            variantError(index, "options")
                          }
                          note={notes[`${variant.key}.option${optionIndex}`]}
                        >
                          <Input
                            value={variant.values[optionIndex] ?? ""}
                            onChange={(event) =>
                              updateVariant(variant.key, {
                                values: variant.values.map((value, i) =>
                                  i === optionIndex ? event.target.value : value,
                                ),
                              })
                            }
                            maxLength={50}
                          />
                        </Field>
                      ))}
                      <Field
                        id={fieldId(`variants.${index}.sku`)}
                        label="SKU"
                        hint="Made from the name if left empty"
                        error={variantError(index, "sku")}
                        note={notes[`${variant.key}.sku`]}
                      >
                        <Input
                          className="font-mono"
                          value={variant.sku}
                          onChange={(event) => {
                            clearError(`variants.${index}.sku`);
                            updateVariant(variant.key, { sku: event.target.value });
                          }}
                          maxLength={64}
                        />
                      </Field>
                      <Field
                        id={fieldId(`variants.${index}.barcode`)}
                        label="Barcode"
                        hint="Optional"
                        error={variantError(index, "barcode")}
                        note={notes[`${variant.key}.barcode`]}
                      >
                        <Input
                          value={variant.barcode}
                          onChange={(event) => {
                            clearError(`variants.${index}.barcode`);
                            updateVariant(variant.key, { barcode: event.target.value });
                          }}
                          maxLength={64}
                        />
                      </Field>
                      <Field
                        id={fieldId(`variants.${index}.retailPrice`)}
                        label={`Price for one ${unit} (Rs)`}
                        hint={smallestOrder(variant.price)}
                        live
                        error={variantError(index, "retailPrice")}
                        note={notes[`${variant.key}.price`]}
                      >
                        <Input
                          inputMode="decimal"
                          className="tabular-nums"
                          value={variant.price}
                          onChange={(event) => {
                            clearError(`variants.${index}.retailPrice`);
                            updateVariant(variant.key, { price: event.target.value });
                          }}
                        />
                      </Field>
                      <Field
                        id={fieldId(`variants.${index}.stockQty`)}
                        label="Stock"
                        hint="Optional"
                        error={variantError(index, "stockQty")}
                        note={notes[`${variant.key}.stock`]}
                      >
                        <Input
                          inputMode="numeric"
                          className="tabular-nums"
                          value={variant.stock}
                          onChange={(event) => {
                            clearError(`variants.${index}.stockQty`);
                            updateVariant(variant.key, { stock: event.target.value });
                          }}
                        />
                      </Field>
                      <Field
                        id={fieldId(`variants.${index}.lowStockLevel`)}
                        label="Low stock at"
                        hint="Optional"
                        error={variantError(index, "lowStockLevel")}
                        note={notes[`${variant.key}.low`]}
                      >
                        <Input
                          inputMode="numeric"
                          className="tabular-nums"
                          value={variant.low}
                          onChange={(event) => {
                            clearError(`variants.${index}.lowStockLevel`);
                            updateVariant(variant.key, { low: event.target.value });
                          }}
                        />
                      </Field>
                    </div>
                    {priceLists.length > 0 ? (
                      <ListPrices
                        lists={priceLists}
                        unit={unit}
                        draft={variant}
                        fieldId={(listId) => fieldId(`variants.${index}.prices.${listId}`)}
                        error={(listId) => variantError(index, `prices.${listId}`)}
                        note={(listId) => notes[`${variant.key}.prices.${listId}`]}
                        onChange={(listId, text) => {
                          clearError(`variants.${index}.prices.${listId}`);
                          updateVariant(variant.key, {
                            prices: { ...variant.prices, [listId]: text },
                          });
                        }}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ol>

            {hasOptions && variants.length < maxVariantsPerProduct ? (
              <Button
                variant="secondary"
                className="self-start"
                onClick={() =>
                  setVariants((current) => [...current, emptyVariant(optionNames.length)])
                }
              >
                <Plus aria-hidden strokeWidth={1.5} />
                Add variant
              </Button>
            ) : null}
          </section>
        </form>
        <div className="mt-8 border-t border-border pt-8">
          {product ? (
            <ProductImages
              slug={slug}
              productId={product.id}
              productName={product.name}
              initial={product.images}
            />
          ) : (
            <section className="flex flex-col gap-1">
              <h3 className="text-body font-semibold text-text">Photos</h3>
              <p className="text-small text-text-secondary">
                Add photos after you save the product.
              </p>
            </section>
          )}
        </div>
        <Dialog open={discarding} onOpenChange={setDiscarding}>
          <DialogContent
            title="Discard your changes?"
            description={
              product ? "What you changed is not saved." : "The product you typed is not saved."
            }
            onOpenAutoFocus={(event) => {
              // Start on the safe choice.
              event.preventDefault();
              keepEditing.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (askedFrom.current instanceof HTMLElement) askedFrom.current.focus();
            }}
            footer={
              <>
                <DialogClose asChild>
                  <Button variant="secondary" ref={keepEditing}>
                    Keep editing
                  </Button>
                </DialogClose>
                <Button variant="danger" onClick={close}>
                  Discard
                </Button>
              </>
            }
          />
        </Dialog>
      </SidePanelContent>
    </Dialog>
  );
}

/** Names by id, remembering those that have since left the list. */
function useKeptNames(items: readonly { id: string; name: string }[]): Record<string, string> {
  const [first] = useState(items);
  return Object.fromEntries([...first, ...items].map((item) => [item.id, item.name]));
}

/** Items shown before the rest is folded into a count. */
const shownItems = 8;

function ShortList({ items }: { items: string[] }) {
  const more = items.length - shownItems;
  if (items.length === 0) return null;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 wrap-anywhere tabular-nums">
      {items.slice(0, shownItems).map((item, index) => (
        <li key={index}>{item}</li>
      ))}
      {more > 0 ? <li>And {more} more</li> : null}
    </ul>
  );
}

/** Said when a save was refused: what changed, and the way to go on without losing edits. */
function ChangedNotice({
  ref,
  changes,
  onUseNewest,
}: {
  ref: Ref<HTMLDivElement>;
  changes: string[];
  onUseNewest: () => void;
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="flex flex-col gap-3 rounded-md bg-warning-bg px-4 py-3 text-body text-text"
    >
      <p className="font-medium">
        This product changed while you had it open. Nothing was saved yet.
      </p>
      <ShortList items={changes} />
      <Button
        variant="secondary"
        className="self-start max-sm:h-auto max-sm:min-h-touch max-sm:py-2 max-sm:whitespace-normal"
        onClick={onUseNewest}
      >
        Use the newest version and keep my edits
      </Button>
    </div>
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
  draft,
  fieldId,
  error,
  note,
  onChange,
}: {
  lists: PriceListRow[];
  unit: string;
  draft: VariantDraft;
  fieldId: (listId: string) => string;
  error: (listId: string) => string | undefined;
  note: (listId: string) => string | undefined;
  onChange: (listId: string, text: string) => void;
}) {
  return (
    <fieldset className="border-t border-border pt-4">
      <legend className="float-left mb-3 w-full text-body font-semibold text-text">
        Price lists, for one {unit}
      </legend>
      <div className="clear-left grid gap-4 sm:grid-cols-2">
        {lists.map((list) => {
          const text = draft.prices[list.id] ?? "";
          return (
            <Field
              key={list.id}
              id={fieldId(list.id)}
              label={`${list.name} (Rs)`}
              hint={text.trim() === "" ? ruleHint(list, draft.price) : undefined}
              error={error(list.id)}
              note={note(list.id)}
            >
              <Input
                inputMode="decimal"
                className="tabular-nums"
                value={text}
                onChange={(event) => onChange(list.id, event.target.value)}
              />
            </Field>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Shown while a product loads for editing. */
export function ProductPanelLoading({ closeHref }: { closeHref: string }) {
  const router = useRouter();
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : router.replace(closeHref, { scroll: false }))}
    >
      <SidePanelContent title="Edit product">
        <div
          className="flex flex-col gap-6"
          role="status"
          aria-busy="true"
          aria-label="Loading product"
        >
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex flex-col gap-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
          <div className="flex flex-col gap-4 border-t border-border pt-8">
            <Skeleton className="h-5 w-20" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Skeleton className="aspect-square rounded-md" />
              <Skeleton className="aspect-square rounded-md" />
            </div>
          </div>
        </div>
      </SidePanelContent>
    </Dialog>
  );
}

/** Shown when the product in the link is gone or belongs elsewhere. */
export function ProductPanelMissing({ closeHref }: { closeHref: string }) {
  const router = useRouter();
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : router.replace(closeHref, { scroll: false }))}
    >
      <SidePanelContent
        title="Product not found"
        description="It may have been deleted. Close this panel to see your products."
        footer={
          <DialogClose asChild>
            <Button variant="secondary">Close</Button>
          </DialogClose>
        }
      />
    </Dialog>
  );
}
