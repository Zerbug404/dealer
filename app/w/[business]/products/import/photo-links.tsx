"use client";

import type { PhotoSummary } from "@/modules/catalog/linked-photos";
import { Card, CardBody, CardHeader } from "@/ui/card";

// Progress and results of the image step of an import (M1 ticket 8).

const count = new Intl.NumberFormat("en-US");
const shownFailures = 50;

export function PhotoProgress({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const text = `Checked ${count.format(done)} of ${count.format(total)} links`;
  return (
    <Card>
      <CardHeader
        title="Adding photos"
        description="Your rows are saved. Downloading the image links from your file."
      />
      <CardBody className="flex flex-col gap-3">
        <div
          role="progressbar"
          aria-label="Adding photos"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={text}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-brand-600 transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-small text-text-secondary tabular-nums">{text}</p>
      </CardBody>
    </Card>
  );
}

export function PhotoResults({ summary }: { summary: PhotoSummary }) {
  const { added, failures } = summary;
  const shown = failures.slice(0, shownFailures);
  return (
    <Card>
      <CardHeader
        title="Photos from links"
        description={
          `${count.format(added)} ${added === 1 ? "photo" : "photos"} added.` +
          (failures.length > 0
            ? ` ${count.format(failures.length)} ${failures.length === 1 ? "link was" : "links were"} not added. Products without photos get them when you import the file again.` +
              (failures.length > shownFailures ? ` Showing the first ${shownFailures}.` : "")
            : "")
        }
      />
      {shown.length > 0 ? (
        <CardBody className="px-0 pb-0 sm:px-0">
          <table className="w-full table-fixed text-left">
            <thead className="border-y border-border bg-bg text-small font-medium text-text-secondary">
              <tr>
                <th scope="col" className="px-5 py-3 font-medium">
                  Link
                </th>
                <th scope="col" className="px-5 py-3 font-medium">
                  Problem
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((failure, index) => (
                <tr key={`${index}-${failure.link}`}>
                  <td className="px-5 py-3 align-top text-body break-all text-text">
                    {failure.link}
                  </td>
                  <td className="px-5 py-3 align-top text-body text-text">{failure.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
      ) : null}
    </Card>
  );
}
