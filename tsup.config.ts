import { stockSpellingsPlugin } from "./build/stock-spellings";
import { stockLexicalTablesPlugin } from "./build/stock-lexical-tables";
import { stockSymptomPlugin } from "./build/stock-symptoms";
import { arrayLoopSources } from "./build/array-loops";
import { preserveRegisteredHelpers } from "./build/registered-helpers";
import { groupEntryFunctions } from "./build/entry-group";
import { scopeIndexRegistrations } from "./build/index-registrations";
import { minify } from "terser";
import { packedVocabularyPlugin } from "./build/packed-vocabulary";
import { lowerWidePatterns } from "./build/single-byte-patterns";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import ts from "typescript";
import { defineConfig } from "tsup";

// esbuild may emit anonymous class expressions whose name is inferred from
// their binding. Preserve those existing names during the later binding pass.
function inferredClassBindings(source: string): string[] {
  const file = ts.createSourceFile("package.js", source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const names = new Set<string>();
  function visit(node: ts.Node): void {
    if (ts.isClassExpression(node) && !node.name) {
      const parent = node.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) names.add(parent.name.text);
      else if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(parent.left)) names.add(parent.left.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return Array.from(names);
}

const traversals = arrayLoopSources();

export default defineConfig({
  esbuildPlugins: [stockSpellingsPlugin(), stockLexicalTablesPlugin(), stockSymptomPlugin(), packedVocabularyPlugin(), {
    name: "typescript-es2015",
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        if (!path.startsWith(resolve("src") + sep)) return undefined;
        const source = await readFile(path, "utf8");
        const traversal = traversals.get(path);
        if (traversal && traversal.original !== source) throw new Error("Changed input " + path);
        const compiled = ts.transpileModule(traversal ? traversal.compiled : source, {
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
      const safe = lowerWidePatterns(output);
      if (path.endsWith(".cjs")) {
        await writeFile(path, safe);
        continue;
      }
      // Compress the ESM before resolving entry dependencies. Keep named
      // functions, class names, arity and reads with possible side effects.
      const scoped = scopeIndexRegistrations(safe);
      const compact = await minify(preserveRegisteredHelpers(scoped), {
        module: true,
        ecma: 2015,
        compress: {
          defaults: true,
          passes: 1,
          inline: false,
          pure_getters: false,
          unsafe: false,
          keep_fargs: true,
          keep_fnames: true,
          keep_classnames: true,
          drop_debugger: false,
          drop_console: false,
        },
        mangle: {
          keep_fnames: true,
          keep_classnames: true,
          reserved: inferredClassBindings(scoped)
        },
        keep_fnames: true,
        keep_classnames: true,
        format: { ascii_only: true }
      });
      if (!compact.code) throw new Error("Expected ES module output");
      await writeFile(path, groupEntryFunctions(compact.code));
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
