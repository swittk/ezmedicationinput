import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

const source = fileURLToPath(new URL("../src", import.meta.url));

const importsByFile = new Map<string, readonly string[]>();

function runtimeImports(filename: string): readonly string[] {
  const cached = importsByFile.get(filename);
  if (cached) return cached;
  const ast = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.ESNext);
  const files: string[] = [];
  const add = (name: ts.Expression | undefined) => {
    if (!name || !ts.isStringLiteral(name) || !name.text.startsWith(".")) return;
    const target = resolve(dirname(filename), name.text);
    for (const candidate of [target + ".ts", resolve(target, "index.ts")]) {
      if (!existsSync(candidate) || !statSync(candidate).isFile()) continue;
      files.push(normalize(candidate));
      break;
    }
  };
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const isImport = ts.isImportDeclaration(statement);
    if (isImport ? statement.importClause?.isTypeOnly : statement.isTypeOnly) continue;
    const clause = isImport ? statement.importClause?.namedBindings : statement.exportClause;
    if (clause && (ts.isNamedImports(clause) || ts.isNamedExports(clause))) {
      const defaultImport = isImport && statement.importClause?.name;
      const members = clause.elements;
      let hasValue = Boolean(defaultImport) || !members.length;
      for (const item of members) if (!item.isTypeOnly) { hasValue = true; break; }
      if (!hasValue) continue;
    }
    add(statement.moduleSpecifier);
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        ts.isIdentifier(node.expression) && node.expression.text === "require")) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  importsByFile.set(filename, files);
  return files;
}

function checkRuntimeBoundary(relative: string, directories: string[], modules: string[] = []): void {
  const entry = resolve(source, relative);
  const forbiddenDirectories = directories.map(name => resolve(source, name) + sep);
  const forbiddenModules = modules.map(name => resolve(source, name));
  const seen = new Set([entry]), agenda = [entry];
  for (let i = 0; i < agenda.length; i++) for (const dependency of runtimeImports(agenda[i])) {
    expect(forbiddenDirectories.some(folder => dependency.startsWith(folder)) ||
      forbiddenModules.indexOf(dependency) >= 0, agenda[i] + " imports " + dependency).toBe(false);
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    agenda.push(dependency);
  }
}
const parserDirectories = ["hpsg", "lexer", "adapters"];
const parserModules = ["parser.ts", "parser-state.ts", "instruction-graph-fhir.ts"];

it("keeps the execution kernel independent of parser and interchange runtime modules", () => {
  checkRuntimeBoundary("execution/engine.ts", parserDirectories, parserModules);
});
it("reads authored Action occurrences without loading parser and interchange runtime modules", () => {
  checkRuntimeBoundary("instruction-occurrence.ts", parserDirectories, parserModules);
});
it("keeps clock normalization out of the execution dependency of comparison and projection", () => {
  checkRuntimeBoundary("canonical/dosage-agreement.ts", ["execution"]);
  checkRuntimeBoundary("timing-summary.ts", ["execution"]);
  checkRuntimeBoundary("fhir.ts", ["execution"]);
});

it("keeps shared measurement and weekday wording independent of grammar and execution runtimes", () => {
  const directories = [...parserDirectories, "execution"];
  const modules = [...parserModules, "instruction-action-locale-adapter.ts"];
  checkRuntimeBoundary("measurement-wording.ts", directories, modules);
  checkRuntimeBoundary("weekday-wording.ts", directories, modules);
  checkRuntimeBoundary("action-complements.ts", directories, modules);
});

it("keeps the native chart independent of selected projection and public parsers", () => {
  checkRuntimeBoundary("hpsg/clause-parser.ts", ["execution"], [
    "parser.ts", "hpsg/projection.ts", "instruction-graph.ts", "opaque-directive-wording.ts",
    "i18n.ts", "fhir.ts", "instruction-graph-fhir.ts"
  ]);
});
