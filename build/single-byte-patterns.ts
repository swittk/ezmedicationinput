import ts from "typescript";

const wide = /[^\x00-\xff]/u;
function quoted(value: string): string {
  return JSON.stringify(value).replace(/[^\x00-\x7f]/g, unit =>
    "\\u" + ("000" + unit.charCodeAt(0).toString(16)).slice(-4));
}

/** esbuild already quotes strings for ASCII output. It leaves RegExp literals
 * and the raw portions of tagged templates untouched. A few such tokens make
 * V8 retain two bytes per character for the complete published script. */
export function lowerWidePatterns(source: string): string {
  if (!wide.test(source)) return source;
  const file = ts.createSourceFile("package.js", source, ts.ScriptTarget.ES2015, true, ts.ScriptKind.JS);
  const edits: Array<{ start: number; end: number; value: string }> = [];
  function visit(node: ts.Node): void {
    if (ts.isRegularExpressionLiteral(node) && wide.test(node.text)) {
      const last = node.text.lastIndexOf("/");
      // Construct from the exact pattern string to preserve observable .source.
      edits.push({ start: node.getStart(file), end: node.end, value:
        "(new RegExp(" + quoted(node.text.slice(1, last)) + "," + quoted(node.text.slice(last + 1)) + "))" });
    } else if (ts.isTaggedTemplateExpression(node) && node.tag.getText(file) === "String.raw") {
      const template = node.template;
      const parts = ts.isNoSubstitutionTemplateLiteral(template) ? [template] :
        [template.head, ...template.templateSpans.map(span => span.literal)];
      for (const part of parts) {
        const raw = part.getText(file);
        if (!wide.test(raw)) continue;
        const end = ts.isTemplateHead(part) || ts.isTemplateMiddle(part) ? "${" : "`";
        // Replace the entire raw segment. Its backslashes remain data even
        // when one immediately precedes a non-Latin character.
        const text = raw.slice(1, -end.length).replace(/\r\n?/g, "\n");
        edits.push({ start: part.getStart(file), end: part.end,
          value: raw[0] + "${" + quoted(text) + "}" + end });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  edits.sort((a, b) => a.start - b.start);
  const chunks: string[] = [];
  let cursor = 0;
  for (const edit of edits) {
    chunks.push(source.slice(cursor, edit.start), edit.value);
    cursor = edit.end;
  }
  return chunks.join("") + source.slice(cursor);
}
