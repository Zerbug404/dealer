"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeStaffAction } from "@/modules/accounts/team-actions";
import { Avatar } from "@/ui/avatar";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";

type MemberRow = {
  userId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  role: "owner" | "staff";
  joined: string;
};

type MemberListProps = {
  slug: string;
  currentUserId: string;
  canRemove: boolean;
  members: MemberRow[];
};

function RemoveButton({ slug, member }: { slug: string; member: MemberRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await removeStaffAction(slug, member.userId);
      if (result.ok) {
        setOpen(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label={`Remove ${member.name}`}>
          Remove
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Remove ${member.name}?`}
        description="They lose access to this business straight away. Unused invite links stop working too, so nobody can join with an old one. You can create new links at any time."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="danger" onClick={remove} disabled={pending}>
              {pending ? "Removing..." : "Remove"}
            </Button>
          </>
        }
      >
        <p role="alert" className="text-small text-danger empty:sr-only">
          {error}
        </p>
      </DialogContent>
    </Dialog>
  );
}

export function MemberList({ slug, currentUserId, canRemove, members }: MemberListProps) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {members.map((member) => (
        <li key={member.userId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
          <Avatar name={member.name} src={member.avatarUrl} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-body font-medium text-text">
                {member.name}
                {member.userId === currentUserId ? (
                  <span className="font-normal text-text-secondary"> (you)</span>
                ) : null}
              </span>
              <Badge tone={member.role === "owner" ? "brand" : "neutral"}>
                {member.role === "owner" ? "Owner" : "Staff"}
              </Badge>
            </span>
            {member.email ? (
              <span className="truncate text-small text-text-secondary">{member.email}</span>
            ) : null}
            <span className="text-small text-text-secondary">Joined {member.joined}</span>
          </div>
          {canRemove && member.role === "staff" ? (
            <RemoveButton slug={slug} member={member} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
