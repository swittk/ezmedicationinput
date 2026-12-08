// Rebuild the legacy RegExp ranges using a Unicode 17.0 build of Node.
import { writeFileSync } from "node:fs";
if (process.versions.unicode !== "17.0") throw new Error("Use Unicode 17.0 to reproduce the stock fallback.");
function ranges(property) {
  const matcher = new RegExp("\\p{" + property + "}", "u");
  const escape = point => "\\u{" + point.toString(16) + "}";
  let output = "", start;
  for (let i = 0; i <= 0x110000; i++) {
    if (i < 0x110000 && matcher.test(String.fromCodePoint(i))) {
      if (start === undefined) start = i;
    } else if (start !== undefined) {
      output += escape(start);
      if (i - 1 !== start) output += "-" + escape(i - 1);
      start = undefined;
    }
  }
  return output;
}
writeFileSync(new URL("../src/unicode-ranges.json", import.meta.url),
  JSON.stringify({ L: ranges("L"), N: ranges("N"), Nd: ranges("Nd") }, null, 2) + "\n");
