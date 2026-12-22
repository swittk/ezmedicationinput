import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

// The direct ports and the shared cached refiner record actual Action lineage.
// Unclassified sources are existing debt, not a proof of their semantic rule.
// Changes to a source or copied owner require an explicit registry entry.
const capacities = new Map([["preserveSelectedActionOrigin", 2], ["recordSelectedActionRefinement", 3], ["refineSelectedAction", 3]]);
const declarationsFile = new URL("./native-action-refinement-sources.json", import.meta.url);
const roles = new Set(["lexical", "argument", "event", "condition", "coordination", "phase", "presentation", "transport", "unclassified"]);
// Frozen source exceptions from the first executable inventory. Auditing a
// source can remove its exception; a new source must declare a real role.
const existingDebt = new Set([
  "f6b96e5222d9eaef8612c981771789c17f1d5e3cef17fb0ec9164ac644377e98", // Existing cached refiner: selectPositionBesideReminder
  "2222fcff903e45f1795c87099dad1e18c0f5d4080dc5be4327731a906bc678ff", // Existing cached refiner: actionDirectiveDaughters
  "93f4491015f77278c522e8fd4dbdca8429f7bd14b17546c9e9fa5c7c057372c2", // Existing cached refiner: completeDirectiveArguments
  "74a2b67bd0f30d4a5f3829c944998e3e00cd92d9965dc138439bfb56c64b8988", // Existing cached refiner: selectedActionCalendarDaughters/bind
  "ffb88ddba2454ddccf09cbf818b5515fd585d562dc5fb8ff9bc908d56947a027", // Existing cached refiner: selectedActionCalendarDaughters/bind
  "0dc12b1e6e197a83c0be2d51c100d50b2cbf571b913f9edd99a36f6573655e44", // Existing cached refiner: procedureCadenceArgument
  "5c8640b2452fe97f1162d0587d664182a456008cc51d052c8e8fb66ce61466ee", // Existing cached refiner: selectedHeldCount
  "33c805e18c10fe28b4cd9249b534d258cd7fd468c11f1dc0ce2437c2264071f5", // preparationUseDaughters
  "0b89557803730bf8665891d08156d6a4c30ac4d97f4d3dbe08c5cfbcce73b281", // selectPreparedApplicationSite
  "0272d0f95339028533c71ccaee231e5f9ead8ff1b69abe91c2d0926a973a473a", // selectedReferenceSites/finish
  "d5d31305cef5429bc3f1cf2b96a9f4e9518fa37fc11d41ab2e01c888649e77c2", // completeConjunctiveEventHeads/complete
  "ff0934544aee802832f4006501c578ca374dcda183eaf57c27ca0b5f1b85f867", // composeUtteranceDaughters
  "d5f9e6ace85919bce102d63c28a8ab7f71ec5ea3436612235c92a6adf13a3707", // selectNextDayEllipsis/select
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
  const cached = call.expression.text === "refineSelectedAction";
  const source = call.arguments[cached ? 1 : 0], copy = call.arguments[cached ? 2 : 1];
  const fields = copy && unparenthesize(copy);
  const copiedBases = cached ? [tokens(fields)] : fields && ts.isObjectLiteralExpression(fields)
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
  if (cached && fields) observeNames(fields);
  else if (fields && ts.isObjectLiteralExpression(fields)) {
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
  const checker = program.getTypeChecker(), src = resolve(root, "src"), actionOrigin = resolve(src, "action-origin.ts"),
    actionBinding = resolve(src, "hpsg/action-binding.ts");
  const rows = [], violations = [];
  function source(moduleSpecifier) {
    return moduleSpecifier && checker.getSymbolAtLocation(moduleSpecifier)?.declarations?.some(d =>
      [actionOrigin, actionBinding].includes(resolve(d.getSourceFile().fileName)));
  }
  const sameCapability = symbol => unalias(symbol, checker)?.declarations?.some(d =>
    ts.isFunctionDeclaration(d) && capacities.has(d.name?.text) &&
      resolve(d.getSourceFile().fileName) === (d.name.text === "refineSelectedAction" ? actionBinding : actionOrigin));
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || relative(src, file.fileName).startsWith("..") ||
        !file.text.includes("action-origin") && !file.text.includes("action-binding") && ![...capacities.keys()].some(name => file.text.includes(name))) continue;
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
          } else if (ts.isCallExpression(parent) && parent.expression === node && parent.arguments.length >= (node.text === "refineSelectedAction" ? 3 : 2) &&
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
