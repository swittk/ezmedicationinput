import { lowerWidePatterns } from "./build/single-byte-patterns";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import ts from "typescript";
import { defineConfig } from "tsup";

export default defineConfig({
  esbuildPlugins: [{
    name: "typescript-es2015",
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        if (!path.startsWith(resolve("src") + sep)) return undefined;
        const source = await readFile(path, "utf8");
        const compiled = ts.transpileModule(source, {
          fileName: path,
          compilerOptions: { target: ts.ScriptTarget.ES2015, module: ts.ModuleKind.ESNext }
        });
        return { contents: compiled.outputText, loader: "js" };
      });
    }
  }],
  minifyWhitespace: true,
  minifySyntax: true,
  async onSuccess() {
    for (const path of ["dist/index.js", "dist/index.cjs"]) {
      const output = await readFile(path, "utf8");
      await writeFile(path, lowerWidePatterns(output));
    }
  },
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: false,
  bundle: true,
  splitting: false,
  clean: true,
  sourcemap: false,
  target: "es6",
  outDir: "dist",
  outExtension({ format }) {
    return {
      js: format === "cjs" ? ".cjs" : ".js"
    };
  }
});
