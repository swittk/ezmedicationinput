import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePath, transformWithEsbuild } from "vite";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("../", import.meta.url));
const src = resolve(root, "src");
const prefix = normalizePath(src) + "/";
const enabled = process.env.EZMED_TEST_PRECOMPILE !== "0";
const sourceFile = id => id.startsWith(prefix) && id.endsWith(".ts") && !id.endsWith(".d.ts");
const sourceWithoutViteTransform = new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ".*\\.ts$");
// Match Vite’s unbundled source transform. Keep the original module IDs,
// sourcemaps, SSR loader and import/mock graph.
const esbuildOptions = {
  target: "esnext",
  charset: "utf8",
  minify: false,
  minifyIdentifiers: false,
  minifySyntax: false,
  minifyWhitespace: false,
  treeShaking: false,
  keepNames: false,
  supported: { "dynamic-import": true, "import-meta": true },
};

async function sourceFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const filename = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(filename));
    else if (entry.isFile() && sourceFile(normalizePath(filename))) files.push(normalizePath(filename));
  }
  return files;
}

function precompiledSources() {
  const compiled = new Map();
  return {
    name: "ezmed-test-precompiled-sources",
    enforce: "pre",
    async buildStart() {
      const started = performance.now();
      compiled.clear();
      const files = await sourceFiles(src);
      let next = 0;
      const compile = async () => {
        for (let index; (index = next++) < files.length;) {
          const file = files[index];
          const original = await readFile(file, "utf8");
          const result = await transformWithEsbuild(original, file, esbuildOptions);
          for (const warning of result.warnings) this.warn(warning.text);
          compiled.set(file, { original, code: result.code, map: result.map });
        }
      };
      await Promise.all([compile(), compile()]);
      console.info(`Precompiled ${compiled.size} source modules in ${Math.round(performance.now() - started)}ms`);
    },
    async load(id) {
      id = normalizePath(id);
      if (!sourceFile(id)) return;
      const result = compiled.get(id);
      if (!result || await readFile(id, "utf8") !== result.original)
        this.error(`Precompiled source does not match the current file: ${id}. Restart the run.`);
      return { code: result.code, map: result.map };
    },
  };
}

export default defineConfig({
  root,
  ...(enabled ? {
    plugins: [precompiledSources()],
    esbuild: { exclude: [/\.js$/, sourceWithoutViteTransform] },
    test: { isolate: true },
  } : {}),
});
