import ranges from "./unicode-ranges.json";

// ES2015 supports Unicode code-point classes. Prefer the host's own Unicode
// version wherever it also supports property escapes (ES2018).
const nativeProperties = (() => {
  try { return new RegExp("\\p{L}", "u").test("A"); } catch { return false; }
})();
const letter = nativeProperties ? "\\p{L}" : ranges.L;
const number = nativeProperties ? "\\p{N}" : ranges.N;
const decimal = nativeProperties ? "\\p{Nd}" : ranges.Nd;
const digit = "[" + decimal + "]";
export const HAS_DECIMAL = new RegExp(digit, "u");
export const STARTS_DECIMAL = new RegExp("^" + digit, "u");
export const ALL_DECIMAL = new RegExp("^" + digit + "+$", "u");
export const SHORT_DECIMAL = new RegExp("^" + digit + "{1,2}$", "u");
export const DECIMAL_RANGE = new RegExp("^(" + digit + "+)([-–—])(" + digit + "+)$", "u");
export const LETTER_OR_NUMBER = new RegExp("[" + letter + number + "]", "u");
export const STARTS_LETTER_OR_NUMBER = new RegExp("^[" + letter + number + "]", "u");
export const ENDS_LETTER_OR_NUMBER = new RegExp("[" + letter + number + "]$", "u");

/** Stock lexical templates use this property inside a character class. */
export function stockLetterClass(source: string): string {
  return nativeProperties ? source : source.split("\\p{L}").join(letter);
}
