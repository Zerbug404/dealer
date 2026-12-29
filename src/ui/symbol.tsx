import { cn } from "@/lib/cn";
import { symbolLayers } from "./brand-paths";

/** The DEALER symbol as three separate layers, back to front, so each can take a colour and move.
 * layerClassNames: back, middle, front. */
export function LayeredSymbol({
  className,
  layerClassNames,
}: {
  className?: string;
  layerClassNames: readonly (string | undefined)[];
}) {
  return (
    <svg viewBox="0 0 712 644" aria-hidden="true" className={className}>
      {symbolLayers.map((path, index) => (
        <path key={index} d={path} className={layerClassNames[index]} />
      ))}
    </svg>
  );
}

/** The DEALER symbol in one colour, where a phone's bar has no room for the word. */
export function DealerSymbol({ className }: { className?: string }) {
  return (
    <span role="img" aria-label="DEALER" className={cn("shrink-0", className)}>
      <LayeredSymbol
        className="h-6.5 w-auto text-site-logo-ink"
        layerClassNames={["fill-current", "fill-current", "fill-current"]}
      />
    </span>
  );
}
