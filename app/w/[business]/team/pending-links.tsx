"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { revokeInviteAction } from "@/modules/accounts/team-actions";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";

type PendingLink = { id: string; role: "owner" | "staff"; created: string; expires: string };

export function PendingLinks({ slug, links }: { slug: string; links: PendingLink[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function revoke(id: string) {
    setError(null);
    setRevoking(id);
    startTransition(async () => {
      const result = await revokeInviteAction(slug, id);
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p role="alert" className="text-small text-danger empty:sr-only">
        {error}
      </p>
      <ul className="flex flex-col divide-y divide-border">
        {links.map((link) => (
          <li key={link.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-center gap-2">
                <Badge tone={link.role === "owner" ? "brand" : "neutral"}>
                  {link.role === "owner" ? "Owner" : "Staff"}
                </Badge>
                <span className="text-small text-text-secondary">Expires {link.expires}</span>
              </span>
              <span className="text-small text-text-secondary">Created {link.created}</span>
            </div>
            <Button
              variant="ghost"
              disabled={pending && revoking === link.id}
              onClick={() => revoke(link.id)}
              aria-label={`Revoke the ${link.role} link created ${link.created}`}
            >
              {pending && revoking === link.id ? "Revoking..." : "Revoke"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
