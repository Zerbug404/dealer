import { businessTypeLabels, businessTypes } from "@/modules/accounts/business-types";
import { Field } from "@/ui/field";
import { Select } from "@/ui/select";

/**
 * The business type, asked once. It has no default value on purpose: with one, the page's
 * scripts would undo a choice made before they were ready.
 */
export function BusinessTypeField({ submitted, error }: { submitted?: string; error?: string }) {
  return (
    <Field id="businessType" label="Business type" error={error}>
      {/* The key applies the choice again after an answer resets the form. */}
      <Select
        key={submitted}
        name="businessType"
        required
        {...(submitted ? { defaultValue: submitted } : {})}
      >
        <option value="">Choose a type</option>
        {businessTypes.map((type) => (
          <option key={type} value={type}>
            {businessTypeLabels[type]}
          </option>
        ))}
      </Select>
    </Field>
  );
}
