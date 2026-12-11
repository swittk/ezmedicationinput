import ts from "typescript";

// One-shot index builders with many backward jumps can trigger compilation
// of the entire bundle initializer. Separate their loops after bundling so
// other functions keep their spelling and the registration order is intact.
const indexWrites = new Map([
  ["DEFAULT_SPAN_BY_END", "set"],
  ["DEFAULT_SEPARABLE_BY_LEAD", "set"],
  ["ACTIVITY_NOUN_SURFACES", "push"],
  ["BODY_SITE_CODE_TEXT", "set"],
  ["REGISTERED_BILATERAL_DEFINITIONS", "set"],
  ["DEFAULT_SUGGESTION_ACTION_SURFACES", "push"]
]);

export function scopeIndexRegistrations(source: string): string {
  const file = ts.createSourceFile("bundle.js", source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const chunks: string[] = [];
  let cursor = 0;
  for (const loop of file.statements) {
    if (!ts.isForOfStatement(loop)) continue;
    let writesIndex = false;
    let safe = true;
    function inspect(node: ts.Node): void {
      if (!safe) return;
      if (ts.isFunctionDeclaration(node) || ts.isClassLike(node) ||
          ts.isAwaitExpression(node) || ts.isYieldExpression(node) ||
          (ts.isForOfStatement(node) && node.awaitModifier) ||
          (ts.isVariableDeclarationList(node) && !(node.flags & ts.NodeFlags.BlockScoped)) ||
          (ts.isIdentifier(node) && node.text === "eval")) {
        safe = false;
        return;
      }
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const { expression: target, name } = node.expression;
        if (ts.isIdentifier(target) && indexWrites.get(target.text) === name.text) {
          writesIndex = true;
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(loop);
    if (!safe || !writesIndex) continue;
    const start = loop.getStart(file);
    chunks.push(source.slice(cursor, start), ";(()=>{", source.slice(start, loop.end), "})();");
    cursor = loop.end;
  }
  return chunks.join("") + source.slice(cursor);
}
