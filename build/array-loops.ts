import ts from "typescript";

// Only the bundled implementation changes. Keep all inferred array types
// and narrowing decisions from the original program. This optimization
// assumes ordinary arrays and the standard array iteration protocol.
export function arrayLoopSources(): Map<string, { original: string, compiled: string }> {
  const settings = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  if (settings.error) throw new Error("Cannot read the project configuration");
  const config = ts.parseJsonConfigFileContent(settings.config, ts.sys, ts.sys.getCurrentDirectory());
  if (config.errors.length) throw new Error("Cannot resolve TypeScript inputs");
  const project = ts.createProgram(config.fileNames, { ...config.options, noEmit: true });
  const checker = project.getTypeChecker();
  if (project.getSyntacticDiagnostics().length || project.getSemanticDiagnostics().length)
    throw new Error("Array traversal requires a checked TypeScript project");
  const sources = new Map<string, { original: string, compiled: string }>();
  const included = new Set(config.fileNames.map(path => ts.sys.resolvePath(path)));

  function isArray(type: ts.Type): boolean {
    if (type.isUnion()) return type.types.length > 0 && type.types.every(isArray);
    return checker.isArrayType(type) || checker.isTupleType(type);
  }
  function mentions(expression: ts.Node, name: string): boolean {
    if (ts.isIdentifier(expression) && expression.text === name) return true;
    return ts.forEachChild(expression, child => mentions(child, name)) === true;
  }
  for (const file of project.getSourceFiles()) {
    const pathname = ts.sys.resolvePath(file.fileName);
    if (file.isDeclarationFile || !included.has(pathname) || !pathname.endsWith(".ts")) continue;
    const edits: { start: number, end: number, insert: string }[] = [];
    let next = 0;
    let unsafe = false;
    function inspect(node: ts.Node, inside: boolean): void {
      if (ts.isIdentifier(node) && (node.text === "eval" || node.text.startsWith("__ezArray")))
        unsafe = true;
      if (inside && ts.isForOfStatement(node) && !node.awaitModifier &&
          ts.isVariableDeclarationList(node.initializer) &&
          (node.initializer.flags & ts.NodeFlags.Const) && node.initializer.declarations.length === 1) {
        const declaration = node.initializer.declarations[0];
        const binding = declaration.name;
        if (ts.isIdentifier(binding) && !declaration.initializer &&
            !mentions(node.expression, binding.text) && isArray(checker.getTypeAtLocation(node.expression))) {
          // Evaluate once. Read length on each iteration and create a
          // fresh block binding even if the original body captures it.
          const array = "__ezArray" + next++;
          const index = array + "Index";
          edits.push({ start: node.getStart(file), end: node.expression.getStart(file),
            insert: "for (let " + array + " = (" });
          edits.push({ start: node.expression.end, end: node.statement.getStart(file),
            insert: "), " + index + " = 0; " + index + " < " + array + ".length; ++" + index +
              ") { const " + binding.getText(file) + " = " + array + "[" + index + "]; " });
          edits.push({ start: node.end, end: node.end, insert: " }" });
        }
      }
      const nested = inside || ts.isFunctionLike(node);
      ts.forEachChild(node, child => inspect(child, nested));
    }
    inspect(file, false);
    if (unsafe || !edits.length) continue;
    const pieces: string[] = [];
    let at = 0;
    for (const edit of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (edit.start < at) throw new Error("Overlapping array loop edits in " + file.fileName);
      pieces.push(file.text.slice(at, edit.start), edit.insert);
      at = edit.end;
    }
    pieces.push(file.text.slice(at));
    sources.set(pathname, { original: file.text, compiled: pieces.join("") });
  }
  return sources;
}
