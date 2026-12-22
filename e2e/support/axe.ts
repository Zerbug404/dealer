import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fails when axe finds a serious or critical WCAG 2.2 AA problem on the page. */
export async function expectAccessible(page: Page) {
  // Next streams page metadata after the content, so right after a navigation the
  // document can briefly have no title. Every page has one: wait for it.
  await expect(page).toHaveTitle(/\S/);
  // A dialog fades in: measured half way, its colours are blended with the page behind
  // it and fail the contrast rule. Wait for what will end; a loading pulse never does.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== "running" ||
          animation.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const problems = results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
      // What axe measured, so a failure in CI can be traced without a rerun.
      details: violation.nodes.map(
        (node) => `${node.html.slice(0, 200)} ${node.failureSummary ?? ""}`,
      ),
    }));
  expect(problems, `Accessibility problems on ${page.url()}`).toEqual([]);
}
