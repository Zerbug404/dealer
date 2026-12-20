"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { formatMoney, parseMoney } from "@/lib/money";
import { saveProductAction } from "@/modules/catalog/actions";
import type { EditableProduct } from "@/modules/catalog/products";
import type { CategoryOption } from "@/modules/catalog/queries";
import { generateSku, maxOptionsPerProduct, parseWholeNumber } from "@/modules/catalog/rules";
import { fieldErrors, maxVariantsPerProduct, productInput } from "@/modules/catalog/validation";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Dialog, DialogClose, SidePanelContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";

type VariantDraft = {
  key: string;
  id?: string;
  sku: string;
  barcode: string;
  /** Option values, in the order of the option names. */
  values: string[];
  price: string;
  stock: string;
  low: string;
};

let nextKey = 1;
const newKey = () => `v${nextKey++}`;

function moneyText(cents: number) {
  return formatMoney(cents).replace(/^Rs /, "").replace(/,/g, "");
}

function emptyVariant(optionCount = 0): VariantDraft {
  return {
    key: newKey(),
    sku: "",
    barcode: "",
    values: Array.from({ length: optionCount }, () => ""),
    price: "",
    stock: "",
    low: "",
  };
}

function draftsFrom(product: EditableProduct | null): VariantDraft[] {
  if (!product) return [emptyVariant()];
  return product.variants.map((variant) => ({
    key: newKey(),
    id: variant.id,
    sku: variant.sku,
    barcode: variant.barcode,
    values: product.optionNames.map((option) => variant.options[option] ?? ""),
    price: moneyText(variant.retailPrice),
    stock: variant.stockQty === null ? "" : String(variant.stockQty),
    low: variant.lowStockLevel === null ? "" : String(variant.lowStockLevel),
  }));
}

/** A number typed in a field: null when empty, NaN when not a whole number. */
function wholeNumber(text: string) {
  const value = parseWholeNumber(text);
  return value === null ? null : value;
}

type PanelProps = {
  slug: string;
  product: EditableProduct | null;
  categories: CategoryOption[];
  /** Where to go when the panel closes: the list with its filters. */
  closeHref: string;
};

/** Side panel to add a product or edit one, with its variants. */
export function ProductPanel({ slug, product, categories, closeHref }: PanelProps) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [tag, setTag] = useState(product?.tag ?? "");
  const [unit, setUnit] = useState(product?.unit ?? "piece");
  const [packSize, setPackSize] = useState(String(product?.packSize ?? 1));
  const [minOrderQty, setMinOrderQty] = useState(String(product?.minOrderQty ?? 1));
  const [status, setStatus] = useState(product?.status ?? "active");
  const [optionNames, setOptionNames] = useState<string[]>(product?.optionNames ?? []);
  const [variants, setVariants] = useState<VariantDraft[]>(() => draftsFrom(product));
  const hasOptions = optionNames.length > 0;

  const clearError = (path: string) =>
    setErrors((current) => {
      if (!(path in current)) return current;
      const { [path]: _cleared, ...rest } = current;
      void _cleared;
      return rest;
    });

  const close = () => router.replace(closeHref, { scroll: false });

  const updateVariant = (key: string, change: Partial<VariantDraft>) =>
    setVariants((current) =>
      current.map((variant) => (variant.key === key ? { ...variant, ...change } : variant)),
    );

  function renameOption(index: number, next: string) {
    setOptionNames((current) => current.map((item, i) => (i === index ? next : item)));
  }

  function removeOption(index: number) {
    const remaining = optionNames.filter((_, i) => i !== index);
    setOptionNames(remaining);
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
    setOptionNames((current) => [...current, current.includes("Colour") ? "Style" : "Colour"]);
    setVariants((current) =>
      current.map((variant) => ({ ...variant, values: [...variant.values, ""] })),
    );
  }

  function toggleOptions(on: boolean) {
    setOptionNames(on ? ["Size"] : []);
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
    const filled = variants.map((variant) =>
      variant.sku.trim() || !name.trim()
        ? variant
        : {
            ...variant,
            sku: generateSku(name, variant.values),
          },
    );
    setVariants(filled);
    const values = {
      name,
      description,
      categoryId: categoryId || null,
      brand,
      tag,
      unit,
      packSize: wholeNumber(packSize) ?? Number.NaN,
      minOrderQty: wholeNumber(minOrderQty) ?? Number.NaN,
      status,
      optionNames: optionNames.map((option) => option.trim()),
      variants: filled.map((variant) => ({
        ...(variant.id ? { id: variant.id } : {}),
        sku: variant.sku,
        barcode: variant.barcode,
        options: Object.fromEntries(
          optionNames.map((option, i) => [option.trim(), (variant.values[i] ?? "").trim()]),
        ),
        retailPrice:
          variant.price.trim() === "" ? Number.NaN : (parseMoney(variant.price) ?? Number.NaN),
        stockQty: wholeNumber(variant.stock),
        lowStockLevel: wholeNumber(variant.low),
      })),
    };
    const parsed = productInput.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      setFormError("Check the highlighted fields.");
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await saveProductAction(slug, product?.id ?? null, parsed.data);
      if (result.ok) {
        toast({ tone: "success", title: product ? "Product saved" : "Product added" });
        close();
      } else {
        setErrors(result.fieldErrors ?? {});
        setFormError(result.error);
      }
    });
  }

  const fieldId = (path: string) => `${formId}-${path.replace(/\./g, "-")}`;
  const variantError = (index: number, field: string) => errors[`variants.${index}.${field}`];

  return (
    <Dialog open onOpenChange={(open) => (open ? null : close())}>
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
          id={formId}
          noValidate
          className="flex flex-col gap-8"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {formError ? (
            <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-body text-danger">
              {formError}
              {errors.variants ? ` ${errors.variants}` : null}
            </p>
          ) : null}

          <section className="flex flex-col gap-4" aria-labelledby={`${formId}-details`}>
            <h3 id={`${formId}-details`} className="text-body font-semibold text-text">
              Details
            </h3>
            <Field id={fieldId("name")} label="Name" error={errors.name}>
              <Input
                value={name}
                onChange={(event) => {
                  clearError("name");
                  setName(event.target.value);
                }}
                maxLength={200}
              />
            </Field>
            <Field
              id={fieldId("description")}
              label="Description"
              hint="Optional"
              error={errors.description}
            >
              <Textarea
                value={description}
                onChange={(event) => {
                  clearError("description");
                  setDescription(event.target.value);
                }}
                maxLength={5000}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={fieldId("categoryId")} label="Category" error={errors.categoryId}>
                <Select
                  value={categoryId}
                  onChange={(event) => {
                    clearError("categoryId");
                    setCategoryId(event.target.value);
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
              <Field id={fieldId("brand")} label="Brand" hint="Optional" error={errors.brand}>
                <Input
                  value={brand}
                  onChange={(event) => {
                    clearError("brand");
                    setBrand(event.target.value);
                  }}
                  maxLength={80}
                />
              </Field>
              <Field
                id={fieldId("unit")}
                label="Unit"
                hint="Such as piece, box or kg"
                error={errors.unit}
              >
                <Input
                  value={unit}
                  onChange={(event) => {
                    clearError("unit");
                    setUnit(event.target.value);
                  }}
                  maxLength={20}
                />
              </Field>
              <Field
                id={fieldId("tag")}
                label="Tag"
                hint="Optional, such as New"
                error={errors.tag}
              >
                <Input
                  value={tag}
                  onChange={(event) => {
                    clearError("tag");
                    setTag(event.target.value);
                  }}
                  maxLength={40}
                />
              </Field>
              <Field id={fieldId("packSize")} label="Pack size" error={errors.packSize}>
                <Input
                  inputMode="numeric"
                  value={packSize}
                  onChange={(event) => {
                    clearError("packSize");
                    setPackSize(event.target.value);
                  }}
                />
              </Field>
              <Field id={fieldId("minOrderQty")} label="Minimum order" error={errors.minOrderQty}>
                <Input
                  inputMode="numeric"
                  value={minOrderQty}
                  onChange={(event) => {
                    clearError("minOrderQty");
                    setMinOrderQty(event.target.value);
                  }}
                />
              </Field>
              <Field
                id={fieldId("status")}
                label="Status"
                hint="Hidden products stay off your store"
              >
                <Select
                  value={status}
                  onChange={(event) => setStatus(event.target.value as "active" | "hidden")}
                >
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                </Select>
              </Field>
            </div>
          </section>

          <section className="flex flex-col gap-4" aria-labelledby={`${formId}-variants`}>
            <div className="flex flex-col gap-1">
              <h3 id={`${formId}-variants`} className="text-body font-semibold text-text">
                {hasOptions ? "Variants" : "SKU, price and stock"}
              </h3>
              <p className="text-small text-text-secondary">
                Prices are Retail prices in LKR. Leave stock empty if you do not track it.
              </p>
            </div>
            <Checkbox
              id={fieldId("hasOptions")}
              label="This product has options"
              description="For example sizes or colours, each with its own SKU and price."
              checked={hasOptions}
              onChange={(event) => toggleOptions(event.target.checked)}
            />

            {hasOptions ? (
              <div className="flex flex-col gap-3">
                {optionNames.map((option, index) => (
                  <div key={index} className="flex items-end gap-2">
                    <Field
                      id={fieldId(`optionNames.${index}`)}
                      label={`Option ${index + 1}`}
                      error={errors[`optionNames.${index}`]}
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
                        ? "flex flex-col gap-4 rounded-md border border-border p-4"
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
                        label="Retail price (Rs)"
                        error={variantError(index, "retailPrice")}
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
      </SidePanelContent>
    </Dialog>
  );
}
