import ts from "typescript";

// Keep the bodies and their public names. This is only a parse-time hint:
// no application function is invoked and no parser state is retained.
export function groupEntryFunctions(source: string): string {
  const name = "bundle.js";
  const config: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2015, allowJs: true, checkJs: true, noResolve: true, noLib: true
  };
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost(config);
  host.getSourceFile = path => path === name ? file : undefined;
  const program = ts.createProgram([name], config, host);
  const checker = program.getTypeChecker();
  if (program.getSyntacticDiagnostics().length || !ts.isExternalModule(file)) return source;

  const declarations = new Map<ts.Symbol, ts.FunctionDeclaration>();
  const calledOnLoad = new Set<ts.Symbol>();
  const modified = new Set<string>();
  let entry: ts.FunctionDeclaration | undefined;
  for (const item of file.statements) {
    // The preamble is valid only for a closed ESM bundle.
    if (ts.isImportDeclaration(item) || (ts.isExportDeclaration(item) && item.moduleSpecifier))
      return source;
    if (!ts.isFunctionDeclaration(item) || !item.name || item.modifiers?.length) continue;
    const symbol = checker.getSymbolAtLocation(item.name);
    if (!symbol || symbol.declarations?.length !== 1) return source;
    declarations.set(symbol, item);
    if (item.name.text === "parseSig") entry = item;
  }
  if (!entry) return source;

  // Follow references held by module initializers as well as direct calls.
  // This graph exists only during packaging. It predicts compile demand;
  // a referenced callback need not run and no entry is removed on a miss.
  const bindings = new Map<ts.Symbol, ts.Node>(declarations);
  const edges = new Map<ts.Node, Set<ts.Node>>();
  function bind(name: ts.Node | undefined, value: ts.Node): void {
    if (!name || !ts.isIdentifier(name)) return;
    const symbol = checker.getSymbolAtLocation(name);
    if (symbol?.declarations?.length === 1) bindings.set(symbol, value);
  }
  function collect(node: ts.Node): void {
    if (ts.isFunctionLike(node)) {
      edges.set(node, new Set());
      if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) bind(node.name, node);
      if (ts.isVariableDeclaration(node.parent) && node.parent.initializer === node)
        bind(node.parent.name, node);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
        node.initializer && !ts.isFunctionLike(node.initializer) &&
        ts.isVariableStatement(node.parent.parent) && ts.isSourceFile(node.parent.parent.parent)) {
      edges.set(node, new Set());
      bind(node.name, node);
    }
    ts.forEachChild(node, collect);
  }
  collect(file);

  // A single conditional site is only a possible request. Keep it
  // separate from references outside a branch.
  // Keep distinct callers separate. Repeated sites in one function
  // can request a body several times without adding another caller.
  const calls = new Map<ts.Node, { target: ts.Node, depth: number }[]>();
  function callSite(owner: ts.Node, target: ts.Node, depth: number): void {
    let entries = calls.get(owner);
    if (!entries) calls.set(owner, entries = []);
    entries.push({ target, depth });
  }

  const conditional = new Map<ts.Node, Set<ts.Node>>();
  const defaults = new Map<ts.Node, Set<ts.Node>>();
  function reference(owner: ts.Node, target: ts.Node, depth: number, defaultPath: boolean): void {
    if (depth && defaultPath) {
      let group = defaults.get(owner);
      if (!group) defaults.set(owner, group = new Set());
      group.add(target);
    }
    if (depth === 0) edges.get(owner)!.add(target);
    if (depth !== 1) return;
    let targets = conditional.get(owner);
    if (!targets) conditional.set(owner, targets = new Set());
    targets.add(target);
  }

  function markWrite(target: ts.Node): void {
    if (ts.isIdentifier(target)) modified.add(target.text);
    else if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target))
      ts.forEachChild(target, markWrite);
  }

  let dynamic = false;
  function visit(node: ts.Node, owner?: ts.Node, branch = 0, nested = false, defaultPath = true): void {
    if (ts.isIdentifier(node) && node.text === "eval") dynamic = true;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) markWrite(node.left);
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken))
      markWrite(node.operand);
    if (ts.isForInStatement(node) || ts.isForOfStatement(node)) markWrite(node.initializer);
    if (edges.has(node)) {
      if (owner && ts.isFunctionLike(node)) reference(owner, node, branch, defaultPath);
      owner = node;
      branch = 0;
      defaultPath = true;
      nested = nested || ts.isFunctionLike(node);
    }
    if (ts.isIdentifier(node)) {
      const p = node.parent;
      if (!((ts.isPropertyAccessExpression(p) || ts.isPropertyAssignment(p) ||
          ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p) || ts.isParameter(p)) &&
          p.name === node)) {
        const symbol = ts.isShorthandPropertyAssignment(p)
          ? checker.getShorthandAssignmentValueSymbol(p) : checker.getSymbolAtLocation(node);
        const target = symbol && bindings.get(symbol);
        if (symbol && target) {
          if (!nested && ts.isCallExpression(p) && p.expression === node) calledOnLoad.add(symbol);
          if (owner && ts.isCallExpression(p) && p.expression === node) callSite(owner, target, branch);
          if (owner) reference(owner, target, branch, defaultPath);
        }
      }
    }
    ts.forEachChild(node, child => {
      const gated = (ts.isIfStatement(node) && node.expression !== child) ||
        (ts.isConditionalExpression(node) && node.condition !== child) ||
        ts.isCaseClause(node) || ts.isDefaultClause(node) || ts.isCatchClause(node) ||
        (ts.isBinaryExpression(node) && node.right === child &&
          (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
           node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken));
      const fallback = (ts.isConditionalExpression(node) && node.whenFalse === child) ||
        (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken);
      visit(child, owner, branch + Number(gated), nested, defaultPath && (!gated || fallback));
    });
  }
  visit(file);
  if (dynamic) return source;

  // Direct calls in loop bodies and after early exits can still be conditional.
  // This predicts demand only. All declarations remain available in either case.
  const reachable = new Set<ts.Node>([entry]);
  for (const from of reachable) {
    for (const target of edges.get(from)!) reachable.add(target);
  }
  // A factory called by a module initializer can register a callback
  // without invoking it. Group the arrow in place: preserve its lexical
  // scope, its argument position, and the factory's original lifetime.
  const registered = new Map<ts.FunctionDeclaration, ts.ArrowFunction[]>();
  for (const [symbol, item] of declarations) {
    if (!calledOnLoad.has(symbol) || !reachable.has(item)) continue;
    const arrows = Array.from(edges.get(item)!).filter(ts.isArrowFunction)
      .filter(fn => fn.pos >= item.pos && fn.end <= item.end).sort((a, b) => a.pos - b.pos);
    if (arrows.length) registered.set(item, arrows);
  }

  // Consider only callers in the original reachable graph. A second
  // independent caller can request the same declaration through a
  // different conditional. Count each caller once, even across many
  // paths, and do not propagate new conditional requests recursively.
  const requested = new Set<ts.Node>();
  const shared = new Set<ts.Node>();
  for (const [caller, roots] of conditional) {
    if (!reachable.has(caller)) continue;
    const fromCaller = new Set(roots);
    for (const next of fromCaller) {
      if (reachable.has(next)) continue;
      if (requested.has(next)) shared.add(next);
      requested.add(next);
      for (const target of edges.get(next)!) fromCaller.add(target);
    }
  }
  for (const target of shared) reachable.add(target);

  // A chain of alternate arms or || operands can end in a direct
  // fallback. Only take that reference. Do not stage its descendants.
  const fallbacks = new Set<ts.Node>();
  for (const [owner, group] of defaults) {
    if (reachable.has(owner)) for (const target of group) fallbacks.add(target);
  }
  for (const target of fallbacks) reachable.add(target);

  // A body invoked from multiple entry functions can receive different
  // runtime values. Plan its single-branch calls together, while leaving
  // arbitrary conditional subtrees deferred.
  const firstOwner = new Map<ts.Node, ts.Node>();
  const commonTargets = new Set<ts.Node>();
  for (const owner of reachable) {
    for (const { target, depth } of calls.get(owner) ?? []) {
      if (depth !== 0 || !reachable.has(target) || target === owner) continue;
      const other = firstOwner.get(target);
      if (!other) firstOwner.set(target, owner);
      else if (other !== owner) commonTargets.add(target);
    }
  }
  const possible = new Set<ts.Node>();
  for (const owner of commonTargets) {
    for (const { target, depth } of calls.get(owner) ?? []) {
      if (depth === 1 && !reachable.has(target)) possible.add(target);
    }
  }
  for (const owner of possible) {
    for (const target of edges.get(owner)!) if (!reachable.has(target)) possible.add(target);
  }
  for (const owner of possible) {
    const seen = new Set<ts.Node>();
    for (const { target, depth } of calls.get(owner) ?? []) {
      if (depth === 1 || seen.has(target)) reachable.add(target);
      seen.add(target);
    }
    reachable.add(owner);
  }

  const demand = moduleConsumers(file, checker);
  if (!demand) return source;
  const groups = new Map<string, ts.FunctionDeclaration[]>();
  const names: string[] = [], body: string[] = [];
  let cursor = 0;
  for (const [symbol, item] of declarations) {
    const arrows = registered.get(item);
    if (arrows) {
      for (const fn of arrows) {
        const start = fn.getStart(file);
        if (start < cursor) return source;
        body.push(source.slice(cursor, start), "(", source.slice(start, fn.end), ")");
        cursor = fn.end;
      }
      continue;
    }
    if (!reachable.has(item) || calledOnLoad.has(symbol) || item.asteriskToken ||
        !item.name || modified.has(item.name.text)) continue;
    const start = item.getStart(file);
    if (demand.exported.has(item)) continue;
    const consumers = demand.paths.get(item);
    if (!consumers || !consumers.length) continue;
    const key = consumers.join(",");
    const group = groups.get(key) || [];
    group.push(item);
    groups.set(key, group);
    names.push(item.name.text);
    body.push(source.slice(cursor, start), ";");
    cursor = item.end;
  }
  if (!names.length || source.includes("__ep$")) return source;
  // Each pure call constructs only local function values or reads a
  // fixed element of the freshly constructed array. Bundlers may drop
  // a whole group without forcing unrelated top-level dependencies.
  const makers = ["function __ep$g(a,i){return a[i]}"];
  const tables: string[] = [];
  const values = new Map<string, string>();
  let index = 0;
  for (const group of groups.values()) {
    const make = "__ep$f" + index;
    const table = "__ep$t" + index++;
    const bodies = group.map(item => "(" + source.slice(item.getStart(file), item.end) + ")");
    const result = group.length === 1 ? bodies[0] : "[" + bodies.join(",") + "]";
    makers.push("function " + make + "(){return " + result + "}");
    if (group.length > 1) tables.push(table + "=/*@__PURE__*/" + make + "()");
    group.forEach((item, slot) => {
      const call = group.length === 1 ? make + "()" : "__ep$g(" + table + "," + slot + ")";
      values.set(item.name!.text, call);
    });
  }
  const initial = names.map(n => n + "=/*@__PURE__*/" + values.get(n)!);
  const output = makers.join("") + "const " + tables.concat(initial).join(",") + ";" +
    body.join("") + source.slice(cursor);
  return groupImmediateExpressions(output);
}

// Track top-level references separately from likely calls. Every module
// initializer and every export is a possible consumer. A constructor may
// combine declarations only if the same set of roots can reach each one.
function moduleConsumers(file: ts.SourceFile, checker: ts.TypeChecker) {
  const owners = new Map<ts.Symbol, ts.Node>();
  const links = new Map<ts.Node, Set<ts.Node>>();
  const roots: ts.Node[] = [];
  const exported = new Set<ts.Node>();
  const specifiers: ts.ExportSpecifier[] = [];
  function record(node: ts.Node, name?: ts.Node): void {
    links.set(node, new Set());
    if (!ts.isFunctionDeclaration(node)) roots.push(node);
    if (!name || !ts.isIdentifier(name)) return;
    const symbol = checker.getSymbolAtLocation(name);
    if (symbol) owners.set(symbol, node);
  }
  for (const node of file.statements) {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) record(decl, decl.name);
    } else if (ts.isExportDeclaration(node)) {
      if (!node.exportClause || !ts.isNamedExports(node.exportClause)) return;
      specifiers.push(...node.exportClause.elements);
    } else if (ts.isExportAssignment(node)) {
      return;
    } else {
      record(node, ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ? node.name : undefined);
    }
  }
  for (const specifier of specifiers) {
    const symbol = checker.getExportSpecifierLocalTargetSymbol(specifier);
    const owner = symbol && owners.get(symbol);
    if (!owner) return;
    roots.push(owner);
    exported.add(owner);
  }
  for (const [node, targets] of links) {
    const visit = (part: ts.Node): void => {
      if (ts.isIdentifier(part)) {
        const symbol = ts.isShorthandPropertyAssignment(part.parent)
          ? checker.getShorthandAssignmentValueSymbol(part.parent)
          : checker.getSymbolAtLocation(part);
        const target = symbol && owners.get(symbol);
        if (target && target !== node) targets.add(target);
      }
      ts.forEachChild(part, visit);
    };
    visit(node);
  }
  const paths = new Map<ts.Node, number[]>();
  for (const owner of links.keys()) paths.set(owner, []);
  roots.forEach((root, index) => {
    const reached = new Set([root]);
    for (const node of reached) {
      paths.get(node)!.push(index);
      for (const next of links.get(node)!) reached.add(next);
    }
  });
  return { exported, paths };
}

// Terser can put a single-use named function directly at its call site.
// Group these calls inside the generated constructors only. Stop at a
// deferred function to avoid paying for unused branches on a later call.
function groupImmediateExpressions(source: string): string {
  const file = ts.createSourceFile("compiled.js", source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const marks: { pos: number, text: string }[] = [];
  function visit(node: ts.Node, active: boolean, eligible: boolean): void {
    if (ts.isFunctionLike(node)) {
      const p = node.parent;
      const factory = ts.isFunctionDeclaration(node) && ts.isSourceFile(p) &&
        /^__ep\$f[0-9]+$/.test(node.name?.text ?? "");
      const grouped = active && ts.isParenthesizedExpression(p) &&
        (ts.isFunctionExpression(node) || ts.isArrowFunction(node));
      const direct = active && eligible && ts.isFunctionExpression(node) &&
        ts.isCallExpression(p) && p.expression === node && !!node.name;
      if (direct) {
        marks.push({ pos: node.getStart(file), text: "(" }, { pos: node.end, text: ")" });
      }
      active = factory || grouped || direct;
      if (!active) return;
      eligible = true;
    }
    ts.forEachChild(node, child => {
      const conditional = (ts.isIfStatement(node) && node.expression !== child) ||
        (ts.isConditionalExpression(node) && node.whenTrue === child) ||
        ts.isCaseClause(node) || ts.isDefaultClause(node) || ts.isCatchClause(node) ||
        (ts.isBinaryExpression(node) && node.right === child &&
          node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken);
      visit(child, active, eligible && !conditional);
    });
  }
  visit(file, false, true);
  const pieces: string[] = [];
  let cursor = 0;
  for (const { pos, text } of marks.sort((a, b) => a.pos - b.pos)) {
    pieces.push(source.slice(cursor, pos), text);
    cursor = pos;
  }
  return pieces.join("") + source.slice(cursor);
}
