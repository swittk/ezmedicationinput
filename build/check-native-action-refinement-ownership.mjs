import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

// These two ports record actual Action lineage in the private Action map.
// Unclassified sources are existing debt, not a proof of their semantic rule.
// Changes to a source or copied owner require an explicit registry entry.
const capacities = new Map([["preserveSelectedActionOrigin", 2], ["recordSelectedActionRefinement", 3]]);
const declarationsFile = new URL("./native-action-refinement-sources.json", import.meta.url);
const roles = new Set(["lexical", "argument", "event", "condition", "coordination", "phase", "presentation", "transport", "unclassified"]);
// Frozen source exceptions from the first executable inventory. Auditing a
// source can remove its exception; a new source must declare a real role.
const existingDebt = new Set([
  "97ee3163e8828ca0d826b3edc3a7a5c639c4df5417919d05bb43a95173573915", // measuredAccompanimentDaughters/close
  "33c805e18c10fe28b4cd9249b534d258cd7fd468c11f1dc0ce2437c2264071f5", // preparationUseDaughters
  "f1ee69f6d983a59f8700083fbbf9f2ca3ccf7f1a79c2ee57936d76a3e7e06fa0", // refineSelectedAction
  "0b89557803730bf8665891d08156d6a4c30ac4d97f4d3dbe08c5cfbcce73b281", // selectPreparedApplicationSite
  "0272d0f95339028533c71ccaee231e5f9ead8ff1b69abe91c2d0926a973a473a", // selectedReferenceSites/finish
  "b987c4150c102f2432da028f59b2bce0bc5031cad4e87d8deb764b867398868b", // localRepeatTime
  "bc3608cba1a11cdb37fcc759af96b12efb9cfcbf6935e165b278f1c2d89103f7", // localRepeatTime
  "244bcf9a032d0976fd7841b5397b29d7d2beecf9e9244f5a30af14c8f03a8e89", // sharedWarningRoute
  "2627025aff3bad6c8b95fe1fe6b2db38db4b8344f08330a1a696d50cc7237312", // warningRepeatAdjuncts
  "d5d31305cef5429bc3f1cf2b96a9f4e9518fa37fc11d41ab2e01c888649e77c2", // completeConjunctiveEventHeads/complete
  "ff0934544aee802832f4006501c578ca374dcda183eaf57c27ca0b5f1b85f867", // composeUtteranceDaughters
  "d5f9e6ace85919bce102d63c28a8ab7f71ec5ea3436612235c92a6adf13a3707", // selectNextDayEllipsis/select
  "e6a633b4827ba5f233e247bb80156b16be5a40e79ad88236d13e0e5a471785be", // selectedArgumentPresenter/frame
]);
const unparenthesize = node => ts.isParenthesizedExpression(node) ? unparenthesize(node.expression) : node;

function tokens(node) {
  if (!node) return "";
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, node.getText());
  const parts = [];
  for (let kind; (kind = scanner.scan()) !== ts.SyntaxKind.EndOfFileToken;) parts.push(scanner.getTokenText());
  return parts.join(" ");
}

function namedDeclaration(node) {
  const scopes = [];
  for (let p = node; p; p = p.parent) {
    if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p) || ts.isFunctionExpression(p)) && p.name)
      scopes.push(p.name.getText());
    else if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent))
      scopes.push(p.parent.name.getText());
  }
  return scopes.reverse().join("/") || "<module>";
}

function ownerSource(call, checker, file, root) {
  const source = call.arguments[0], copy = call.arguments[1];
  const fields = copy && unparenthesize(copy);
  const copiedBases = fields && ts.isObjectLiteralExpression(fields)
    ? fields.properties.filter(ts.isSpreadAssignment).map(p => tokens(p.expression))
    : [tokens(fields)];
  const fieldsSources = new Map();
  const watch = (symbol, declaration, initial) => {
    if (!fieldsSources.has(symbol)) fieldsSources.set(symbol, { declaration, initial, writes: [] });
  };
  const observeNames = node => {
    if (ts.isIdentifier(node) &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
        !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) {
      const symbol = checker.getSymbolAtLocation(node), declaration = symbol?.valueDeclaration;
      if (declaration?.getSourceFile() === file) {
        if (ts.isVariableDeclaration(declaration)) watch(symbol, declaration, tokens(declaration.initializer));
        else if (ts.isBindingElement(declaration)) watch(symbol, declaration, tokens(declaration.parent.parent.initializer));
        else if (ts.isParameter(declaration)) watch(symbol, declaration, "parameter");
      }
    }
    ts.forEachChild(node, observeNames);
  };
  if (source) observeNames(source);
  if (fields && ts.isObjectLiteralExpression(fields)) {
    for (const property of fields.properties) if (ts.isSpreadAssignment(property)) observeNames(property.expression);
  } else if (fields) observeNames(fields);
  const containers = new Set();
  for (const { declaration } of fieldsSources.values()) {
    let enclosing = declaration.parent;
    for (; enclosing && !ts.isFunctionLike(enclosing); enclosing = enclosing.parent) {}
    if (enclosing?.body) containers.add(enclosing.body);
  }
  const inspectWrites = node => {
    if (node.pos >= call.end) return;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      let dest = unparenthesize(node.left);
      while (ts.isPropertyAccessExpression(dest) || ts.isElementAccessExpression(dest)) dest = unparenthesize(dest.expression);
      if (ts.isIdentifier(dest)) {
        const owner = fieldsSources.get(checker.getSymbolAtLocation(dest));
        if (owner && !owner.writes.includes(node)) owner.writes.push(node);
      }
    }
    ts.forEachChild(node, inspectWrites);
  };
  for (const container of containers) inspectWrites(container);
  const names = [...fieldsSources].map(([symbol, { initial, writes }]) =>
    writes.length ? [symbol.name, initial, writes.map(tokens)] : [symbol.name, initial])
    .sort(([a], [b]) => a.localeCompare(b));
  return [relative(root, file.fileName), namedDeclaration(call.parent), call.expression.text, tokens(source), copiedBases, names];
}

export function nativeActionRefinementInventory(program, root, unalias, literalProperty) {
  const checker = program.getTypeChecker(), src = resolve(root, "src"), actionOrigin = resolve(src, "action-origin.ts");
  const rows = [], violations = [];
  function source(moduleSpecifier) {
    return moduleSpecifier && checker.getSymbolAtLocation(moduleSpecifier)?.declarations?.some(d =>
      resolve(d.getSourceFile().fileName) === actionOrigin);
  }
  const sameCapability = symbol => unalias(symbol, checker)?.declarations?.some(d =>
    ts.isFunctionDeclaration(d) && capacities.has(d.name?.text) && resolve(d.getSourceFile().fileName) === actionOrigin);
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || relative(src, file.fileName).startsWith("..") ||
        !file.text.includes("action-origin") && ![...capacities.keys()].some(name => file.text.includes(name))) continue;
    const location = node => {
      const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
      return relative(root, file.fileName) + ":" + (line + 1) + ":" + (character + 1);
    };
    const report = node => violations.push(location(node) + ": name the Action refinement capability directly at its registered source; cannot alias, cast, reflect or export it");
    function visit(node) {
      if (ts.isImportDeclaration(node) && source(node.moduleSpecifier) &&
          node.importClause?.namedBindings && ts.isNamespaceImport(node.importClause.namedBindings)) report(node);
      if (ts.isExportDeclaration(node) && (!node.exportClause || ts.isNamespaceExport(node.exportClause)) &&
          source(node.moduleSpecifier)) report(node);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          source(node.arguments[0])) report(node);
      if (ts.isIdentifier(node) && (capacities.has(node.text) || ts.isImportSpecifier(node.parent))) {
        const parent = node.parent;
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
        if (sameCapability(symbol)) {
          if (ts.isImportSpecifier(parent) && !parent.propertyName ||
              ts.isFunctionDeclaration(parent) && parent.name === node) {
            // Names alone do not publish or consume an owner.
          } else if (ts.isCallExpression(parent) && parent.expression === node && parent.arguments.length >= 2 &&
              parent.arguments.length <= capacities.get(node.text)) {
            rows.push({ source: ownerSource(parent, checker, file, root), at: location(node) });
          } else report(node);
        }
      } else if (ts.isElementAccessExpression(node)) {
        const key = literalProperty(node.argumentExpression, checker);
        if (capacities.has(key) && sameCapability(checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), key)))
          report(node);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  return { rows, violations };
}

export function unclassifiedActionRefinementViolations(receipts) {
  const violations = [];
  for (const [role, count, ...source] of receipts) {
    if (role !== "unclassified") continue;
    const key = createHash("sha256").update(JSON.stringify(source)).digest("hex");
    if (count !== 1 || !existingDebt.has(key))
      violations.push("New Action refinement " + source[1] + " cannot be registered as unclassified");
  }
  return violations;
}

export function nativeActionRefinementOwnershipViolations(program, root, unalias, literalProperty) {
  const { rows, violations } = nativeActionRefinementInventory(program, root, unalias, literalProperty);
  const registered = JSON.parse(readFileSync(declarationsFile, "utf8"));
  violations.push(...unclassifiedActionRefinementViolations(registered));
  const sources = new Map();
  for (const [role, count, ...source] of registered) {
    const key = JSON.stringify(source);
    if (sources.has(key) || !(count > 0 && Number.isInteger(count)) || !roles.has(role))
      violations.push("Invalid registered Action refinement source: " + key);
    sources.set(key, { role, remaining: count });
  }
  for (const { source, at } of rows) {
    const declared = sources.get(JSON.stringify(source));
    if (!declared || declared.remaining-- <= 0)
      violations.push(at + ": unregistered Action refinement role/source in " + source[1] +
        " (" + source[3] + "); audit the original selected owner before registering this writer");
  }
  for (const [key, { role, remaining }] of sources) if (remaining > 0)
    violations.push("Stale registered Action refinement role/source (" + role + "): " + key);
  return violations;
}
