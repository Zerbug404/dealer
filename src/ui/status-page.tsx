import { Card, CardBody } from "./card";

/** A centred message card for 404 and error pages. */
export function StatusPage({
  title,
  description,
  reference,
  children,
}: {
  title: string;
  description: React.ReactNode;
  /** An error reference people can quote to support. */
  reference?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardBody className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold text-text">{title}</h1>
            <p className="text-body break-words text-text-secondary">{description}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">{children}</div>
          {reference ? (
            <p className="text-small text-text-secondary">
              Reference <span className="font-mono">{reference}</span>
            </p>
          ) : null}
        </CardBody>
      </Card>
    </main>
  );
}
