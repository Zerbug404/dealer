/**
 * Page data with ordinary spaces. Store cards join "Rs" to its number with a no-break space, so
 * a search for "Rs 800" in the raw page would miss a price that is there.
 */
export const plainText = (html: string) => html.replaceAll(/\u00a0|&nbsp;|\\u00a0/gi, " ");
