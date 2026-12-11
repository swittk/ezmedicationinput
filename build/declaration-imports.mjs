// ESM consumers resolve relative declaration imports with Node rules.
// Preserve every emitted declaration except for its module specifiers.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

const root = resolve("dist");
const files = new Set(readdirSync(root, { recursive: true })
  .filter(name => name.endsWith(".d.ts")).map(name => join(root, name)));
if (!files.has(join(root, "index.d.ts"))) throw new Error("Missing entry declaration");
for (const path of files) {
  const text = readFileSync(path, "utf8");
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  const inserts = [];
  function visit(node) {
    const name = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier :
      ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal :
      ts.isExternalModuleReference(node) ? node.expression : undefined;
    if (name && ts.isStringLiteral(name) && /^\.\.?\//.test(name.text) && !name.text.endsWith(".js")) {
      const target = resolve(dirname(path), name.text);
      const suffix = files.has(target + ".d.ts") ? ".js" :
        files.has(join(target, "index.d.ts")) ? "/index.js" : undefined;
      if (!suffix) throw new Error("Unresolved declaration import " + name.text + " in " + path);
      inserts.push([name.end - 1, suffix]);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!inserts.length) continue;
  let result = text;
  for (const [at, suffix] of inserts.reverse()) result = result.slice(0, at) + suffix + result.slice(at);
  writeFileSync(path, result);
}
