/** Why a form was not saved, read out when it appears. */
export function FormError({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
      {children}
    </p>
  );
}
