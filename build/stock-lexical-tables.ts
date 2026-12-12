import { resolve } from "node:path";
import type { Plugin } from "esbuild";
import * as thai from "../src/lexer/locales/th-lexical-tables";

// These are fixed, locale-owned indexes. Run their source builders once when
// packaging. Configured dictionaries and registered lexer packs still enter
// through the normal runtime registry. Sets retain their insertion order.
export function stockLexicalTablesPlugin(): Plugin {
  const path = resolve("src/lexer/locales/th-lexical-tables.ts");
  return {
    name: "stock-lexical-tables",
    setup(build) {
      build.onLoad({ filter: /[/\\]th-lexical-tables\.ts$/ }, args => {
        if (args.path !== path) return;
        const fields = Object.entries(thai).map(([name, value]) => {
          const data = value instanceof Set ? Array.from(value) : value;
          const raw = JSON.stringify(data);
          const expression = "JSON.parse(" + JSON.stringify(raw) + ")";
          return "export const " + name + " = /* @__PURE__ */ " +
            (value instanceof Set ? "new Set(" + expression + ")" : expression) + ";";
        });
        return { contents: fields.join("\n"), loader: "js" };
      });
    }
  };
}
