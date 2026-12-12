import type { Plugin } from "esbuild";
import { resolve } from "node:path";
import { stockSymptoms } from "../src/stock-symptom-data";

/** The default vocabulary is fixed. A supplied symptom or PRN dictionary
 * still goes through its original lookup and provider registration. */
export function stockSymptomPlugin(): Plugin {
  const source = resolve("src/stock-symptom-data.ts");
  return {
    name: "stock-symptom-dictionary",
    setup(build) {
      build.onLoad({ filter: /[/\\]stock-symptom-data\.ts$/ }, ({ path }) => {
        if (path !== source) return;
        const data = JSON.stringify(stockSymptoms);
        return { contents: "export const stockSymptoms = /* @__PURE__ */ JSON.parse(" + JSON.stringify(data) + ");", loader: "js" };
      });
    }
  };
}
