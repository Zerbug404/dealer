import { commonUnits } from "@/modules/catalog/units";

/** Suggestions for a unit input (`list={id}`). Any other word can still be typed. */
export function UnitOptions({ id }: { id: string }) {
  return (
    <datalist id={id}>
      {commonUnits.map((unit) => (
        <option key={unit} value={unit} />
      ))}
    </datalist>
  );
}
