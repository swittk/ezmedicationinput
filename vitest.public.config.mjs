// Run with vitest run --dir test --config vitest.public.config.mjs
// Opt-in one-shot suite. Keep isolated Vitest environments. Only collapse
// the source graph for fixtures whose sole project dependency is the API.
import { build } from "esbuild";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve("src");
const virtual = "\0ezmed-public-source";
function publicEntry(id, importer) {
  const path = resolve(dirname(importer), id);
  return path === root || path === root + "/index" || path === root + "/index.ts";
}
function standalone(file) {
  const text = readFileSync(file, "utf8");
  if (/\b(?:vi|vitest)\s*\.|\b(?:require|import)\s*\(/.test(text)) return false;
  return ts.preProcessFile(text, true, true).importedFiles.every(({fileName}) =>
    fileName === "vitest" || fileName.startsWith("node:") || publicEntry(fileName, file));
}

export default {
  test: { isolate: true },
  plugins: [{
    name: "isolated-public-source",
    enforce: "pre",
    resolveId(id, importer) {
      if (importer?.endsWith(".spec.ts") && id.startsWith(".") &&
          publicEntry(id, importer) && standalone(importer)) return virtual;
    },
    async load(id) {
      if (id !== virtual) return;
      const result = await build({
        entryPoints: ["src/index.ts"], platform: "node", format: "esm",
        target: "node18", bundle: true, write: false, treeShaking: false
      });
      return result.outputFiles[0].text;
    }
  }]
};
