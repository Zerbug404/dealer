import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fails when axe finds a serious or critical WCAG 2.2 AA problem on the page. */
export async function expectAccessible(page: Page) {
  // Next streams page metadata after the content, so right after a navigation the
  // document can briefly have no title. Every page has one: wait for it.
  await expect(page).toHaveTitle(/\S/);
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
