export const codeLength = 6;

const digits = (text: string) => text.replace(/\D/g, "");

/**
 * The code in what was typed, pasted or filled in, and where the caret belongs in it. When
 * there are too many digits, the ones after the caret make room, so typing in a full code
 * replaces the digit in that box.
 */
export function tidyCode(text: string, caret: number): { code: string; caret: number } {
  const before = digits(text.slice(0, caret)).slice(0, codeLength);
  const after = digits(text.slice(caret));
  const extra = Math.max(0, before.length + after.length - codeLength);
  return { code: before + after.slice(extra), caret: before.length };
}
