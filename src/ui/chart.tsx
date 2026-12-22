"use client";

// One series of daily values as columns (docs/specs/M5-billing.md, technical scope 6).
// Colours come from the design tokens through CSS variables; screen readers get a
// table of the same numbers instead of the drawing.
import { formatMoney } from "@/lib/money";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type ChartPoint = { date: string; value: number };

type DailyChartProps = {
  /** What the values are, for the table caption and tooltip ("Sales"). */
  label: string;
  points: ChartPoint[];
  /** Money in cents, or a count. */
  unit: "money" | "count";
};

const counts = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const formats = {
  money: {
    value: formatMoney,
    // A no-break space: a normal one lets "Rs 12.5K" wrap onto two lines.
    axis: (cents: number) => `Rs\u00a0${compact.format(Math.floor(cents / 100))}`,
  },
  count: { value: (n: number) => counts.format(n), axis: (n: number) => compact.format(n) },
};

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const fullDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);

function ChartTooltip({
  active,
  payload,
  label,
  format,
  name,
}: {
  active?: boolean;
  payload?: { value?: number | string }[];
  label?: string | number;
  format: (value: number) => string;
  name: string;
}) {
  if (!active || !payload?.length || typeof label !== "string") return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-small shadow-overlay">
      <p className="text-text-secondary">{fullDay.format(asDate(label))}</p>
      <p className="font-medium text-text tabular-nums">
        {name}: {format(Number(payload[0]?.value ?? 0))}
      </p>
    </div>
  );
}

export function DailyChart({ label, points, unit }: DailyChartProps) {
  const format = formats[unit].value;
  const formatAxis = formats[unit].axis;
  // Ticks every week or so, never crowded.
  const step = points.length > 31 ? 14 : points.length > 7 ? 7 : 1;
  const ticks = points
    .filter((_, index) => (points.length - 1 - index) % step === 0)
    .map((p) => p.date);
  return (
    <figure className="flex flex-col gap-2">
      <div aria-hidden="true" className="h-64 w-full text-small">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={points}
            margin={{ top: 8, right: 24, bottom: 0, left: 0 }}
            barCategoryGap="30%"
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeWidth={1} />
            <XAxis
              dataKey="date"
              ticks={ticks}
              tickFormatter={(date: string) => dayLabel.format(asDate(date))}
              tickLine={false}
              axisLine={{ stroke: "var(--color-border)" }}
              tick={{ fill: "var(--color-text-secondary)" }}
              interval="preserveEnd"
              minTickGap={8}
            />
            <YAxis
              allowDecimals={false}
              tickFormatter={formatAxis}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--color-text-secondary)" }}
              width={unit === "money" ? 72 : 56}
            />
            <Tooltip
              cursor={{ fill: "var(--color-muted)" }}
              content={<ChartTooltip format={format} name={label} />}
              isAnimationActive={false}
            />
            <Bar
              dataKey="value"
              fill="var(--color-brand-600)"
              radius={[4, 4, 0, 0]}
              maxBarSize={16}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{label} per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">{label}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.date}>
              <th scope="row">{fullDay.format(asDate(point.date))}</th>
              <td>{format(point.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
