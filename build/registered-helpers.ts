import ts from "typescript";

// A compressor can move a single-use declaration into its caller even
// when body inlining is disabled. Keep shared function identities for
// the formatter and for functions passed as values at module setup.
// The graph only selects optimizer hints. It never filters execution.
export function preserveRegisteredHelpers(source: string): string {
  const name = "bundle.js";
  const config: ts.CompilerOptions = {
    allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.ES2015
  };
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost(config);
  host.getSourceFile = path => path === name ? file : undefined;
  const program = ts.createProgram([name], config, host);
  if (program.getSyntacticDiagnostics().length || !ts.isExternalModule(file)) return source;
  const checker = program.getTypeChecker();
  const functions = new Map<ts.Symbol, ts.FunctionDeclaration>();
  const roots = new Set<ts.FunctionDeclaration>();
  for (const top of file.statements) {
    if (!ts.isFunctionDeclaration(top) || !top.name || !top.body) continue;
    const symbol = checker.getSymbolAtLocation(top.name);
    if (symbol?.declarations?.length !== 1) continue;
    functions.set(symbol, top);
    if (top.name.text === "formatSig") roots.add(top);
  }

  const calls = new Map<ts.FunctionDeclaration, ts.FunctionDeclaration[]>();
  const uses = new Map<ts.FunctionDeclaration, ts.Identifier | undefined>();
  function inspect(node: ts.Node, owner?: ts.FunctionDeclaration, nested = false): void {
    if (ts.isFunctionDeclaration(node) && ts.isSourceFile(node.parent)) owner = node;
    else if (ts.isFunctionLike(node)) nested = true;
    if (ts.isIdentifier(node) && !ts.isExportSpecifier(node.parent)) {
      const symbol = checker.getSymbolAtLocation(node);
      const fn = symbol && functions.get(symbol);
      if (fn && node !== fn.name) {
        const direct = ts.isCallExpression(node.parent) && node.parent.expression === node;
        if (direct && owner) {
          let list = calls.get(owner);
          if (!list) calls.set(owner, list = []);
          list.push(fn);
        } else if (!direct && !owner && !nested) {
          roots.add(fn);
        }
        uses.set(fn, direct && !uses.has(fn) ? node : undefined);
      }
    }
    ts.forEachChild(node, child => inspect(child, owner, nested));
  }
  inspect(file);

  const positions: number[] = [];
  for (const fn of roots) {
    for (const callee of calls.get(fn) ?? []) roots.add(callee);
    const site = uses.get(fn);
    if (site) positions.push(site.getStart(file));
  }
  const pieces: string[] = [];
  let cursor = 0;
  for (const start of positions.sort((a, b) => a - b)) {
    pieces.push(source.slice(cursor, start), "/*@__NOINLINE__*/");
    cursor = start;
  }
  return pieces.join("") + source.slice(cursor);
}
