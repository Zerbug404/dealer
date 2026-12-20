"use client";

import { Copy, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger, SidePanelContent } from "@/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { ToastProvider, useToast } from "@/ui/toast";

function Demos() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">Open dialog</Button>
        </DialogTrigger>
        <DialogContent
          title="Remove Nimal from your team?"
          description="Nimal will lose access to this business straight away."
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="danger">Remove</Button>
              </DialogClose>
            </>
          }
        />
      </Dialog>

      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">Open side panel</Button>
        </DialogTrigger>
        <SidePanelContent
          title={
            <>
              Order <span className="font-mono">OD-10456</span>
            </>
          }
          description="Side panel on desktop, full screen on phones."
          footer={
            <DialogClose asChild>
              <Button variant="secondary">Close</Button>
            </DialogClose>
          }
        >
          <p className="text-body text-text-secondary">
            Long content scrolls inside the panel while the header and footer stay in place.
          </p>
        </SidePanelContent>
      </Dialog>

      <Button
        variant="secondary"
        onClick={() => toast({ tone: "success", title: "Invite link copied" })}
      >
        Show success toast
      </Button>
      <Button
        variant="secondary"
        onClick={() =>
          toast({ tone: "error", title: "Logo not saved", description: "Use a file under 2 MB." })
        }
      >
        Show error toast
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" aria-label="More actions">
            <MoreHorizontal aria-hidden strokeWidth={1.5} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Invite link</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => toast({ tone: "success", title: "Link copied" })}>
            <Copy aria-hidden strokeWidth={1.5} />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            tone="danger"
            onSelect={() => toast({ tone: "success", title: "Link deleted" })}
          >
            <Trash2 aria-hidden strokeWidth={1.5} />
            Delete link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function OverlayDemo() {
  return (
    <ToastProvider>
      <Demos />
    </ToastProvider>
  );
}
