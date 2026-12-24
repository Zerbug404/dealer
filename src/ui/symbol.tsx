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
