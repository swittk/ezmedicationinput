import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceRoot = resolve(root, "src");
const signature = resolve(sourceRoot, "hpsg/signature.ts");

// Authorities of the existing interfaces, not another list of productions:
// new callable interface members must state whether they can construct,
// merely observe or transport an already selected source.
const interfaces = {
  HpsgCurrentDaughterQuery: {
    native: "read-original", classify: "observe", compose: "observe",
    transfer: "transport-current", project: "observe"
  },
  HpsgResultPort: { state: "observe", current: "transport-current" },
  HpsgNativePayload: {
    native: "read-original", compose: "registered-construct",
    materialize: "transport-original", term: "observe"
  },
  HpsgRestrictedProduction: {
    nativePayload: "bind-original", nativeConstraintEdges: "observe",
    liveAdmits: "admit", unchangedAdmission: "observe", stableDaughters: "observe",
    admitsSealedRight: "admit", daughterRoles: "observe", constructedRoles: "observe",
    needsNativeLeft: "observe", closedDependencies: "observe", prepareContinuation: "observe",
    classify: "observe", compose: "observe", project: "observe", seed: "registered-construct",
    selection: { leaf: "observe", mother: "observe", incompatibleRight: "observe" },
    ranking: {
      memberFeatures: "observe", sameMemberRankInput: "observe", sharedSources: "observe",
      memberCount: "observe", featureBound: "observe", ownedSourceBound: "observe",
      familyOwnedSourceBound: "observe", isPending: "observe"
    }
  },
  HpsgDaughterRelation: {
    admits: "admit", keys: "observe", left: "observe", right: "observe",
    sourceTerm: "observe", constructedTerm: "observe"
  },
  HpsgDaughterJoin: { left: "observe", right: "observe" },
  HpsgDaughterPorts: {
    meaning: "observe", source: "observe", left: "observe", right: "observe"
  },
  HpsgOutsideDaughters: { $call: "admit", native: "admit" },
  HpsgDaughterValueKey: { read: "observe" },
  HpsgPhraseDaughterKeys: { left: "observe", right: "observe", source: "observe" },
  CompiledConstraintPlan: { publishedCurrent: "transport-current", classify: "observe", compose: "observe", project: "observe", constructedRoles: "observe" },
  CompiledDaughterPlan: { combine: "bound-original" }
};

const exportedEntries = {
  "hpsg/daughter-relation.ts": {
    compileDaughterPlan: "bind-original", registeredNativeDaughter: "named-original",
    publishAdmittedChartDaughter: "bound-ordinary", publishNominatedDaughter: "lexical-nomination"
  },
  "hpsg/selected-operands.ts": { orderedRightOperands: "selected-original" },
  "hpsg/closed-native-product.ts": {
    orderedIntervals: "enumerate-original", joinIndependentOperands: "fold-original",
    completeClosedNativeProduct: "fold-original", factorNativeOperands: "observe-original"
  }
};

function noun(name) {
  if (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name))) return name.text;
}
function originalSymbol(checker, symbol) {
  while (symbol?.flags & ts.SymbolFlags.Alias) {
    const next = checker.getAliasedSymbol(symbol);
    if (next === symbol) break;
    symbol = next;
  }
  return symbol;
}
function inProduction(file) {
  const path = relative(sourceRoot, file);
  return !path.startsWith("..") ? path : undefined;
}
function declaredAt(node) {
  const path = inProduction(node.getSourceFile().fileName);
  if (!path) return;
  const name = noun(node.name);
  if (name) return path + "#" + name;
}
function enclosing(node) {
  const labels = [];
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p) || ts.isClassDeclaration(p)) {
      const name = noun(p.name);
      if (name) labels.unshift(name);
    } else if (ts.isArrowFunction(p) && ts.isVariableDeclaration(p.parent)) {
      const name = noun(p.parent.name);
      if (name) labels.unshift(name);
    }
  }
  return labels.join(".");
}

function registeredIDs(expression, checker, seen = new Set()) {
  if (!expression || seen.has(expression)) return [];
  seen.add(expression);
  if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isParenthesizedExpression(expression))
    return registeredIDs(expression.expression, checker, seen);
  if (ts.isObjectLiteralExpression(expression)) {
    const own = expression.properties.find(p => ts.isPropertyAssignment(p) && noun(p.name) === "id");
    if (own && ts.isStringLiteralLike(own.initializer)) return [own.initializer.text];
    return expression.properties.flatMap(p => ts.isSpreadAssignment(p) ? registeredIDs(p.expression, checker, seen) : []);
  }
  if (ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression)) {
    const symbol = originalSymbol(checker, checker.getSymbolAtLocation(expression));
    return (symbol?.declarations ?? []).flatMap(d => ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d)
      ? registeredIDs(d.initializer, checker, seen) : []);
  }
  if (ts.isConditionalExpression(expression))
    return [...registeredIDs(expression.whenTrue, checker, seen), ...registeredIDs(expression.whenFalse, checker, seen)];
  if (!ts.isCallExpression(expression)) return [];
  // Inspect only the original declared factory, not nested callbacks or
  // implementation calls that are not returned as the rule descriptor.
  const signature = checker.getResolvedSignature(expression)?.declaration;
  const body = signature?.body;
  if (!body) return [];
  if (!ts.isBlock(body)) return registeredIDs(body, checker, seen);
  const ids = [];
  const returns = node => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) ids.push(...registeredIDs(node.expression, checker, seen));
    else ts.forEachChild(node, returns);
  };
  returns(body);
  return ids;
}

/** Machine index of actual typed calls in the current program. Rule-valued
 * arguments are followed to their original declaration when statically
 * bound; dynamic chart/forest dispatch stays explicitly bound at runtime. */
export function nativeOwnershipConsumerInventory(program, { scan = true } = {}) {
  const checker = program.getTypeChecker(), methods = new Map(), direct = new Map();
  const interfacesFound = [], violations = [], rows = [], families = [];
  const contractFiles = [signature, resolve(sourceRoot, "hpsg/daughter-relation.ts")];
  function categorize(declaration, authority, prefix) {
    for (const member of declaration.members) {
      const key = ts.isCallSignatureDeclaration(member) ? "$call" : noun(member.name);
      if (!key) continue;
      const boundary = prefix + "." + key;
      const kind = authority?.[key];
      if (member.type && ts.isTypeLiteralNode(member.type)) {
        categorize(member.type, kind, boundary);
        continue;
      }
      const symbol = member.name && checker.getSymbolAtLocation(member.name);
      const callable = ts.isCallSignatureDeclaration(member) ||
        symbol && checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(symbol, member)).getCallSignatures().length;
      if (!callable) continue;
      if (typeof kind !== "string") violations.push(member.getSourceFile().fileName + ": declare ownership authority for " + boundary);
      else methods.set(member, { kind, boundary });
    }
  }
  for (const contract of contractFiles) for (const declaration of program.getSourceFile(contract)?.statements ?? []) {
    if (!ts.isInterfaceDeclaration(declaration)) continue;
    const name = declaration.name.text;
    const authority = interfaces[name];
    if (!authority) continue;
    interfacesFound.push(name);
    categorize(declaration, authority, name);
  }
  for (const [path, operations] of Object.entries(exportedEntries)) {
    const module = program.getSourceFile(resolve(sourceRoot, path));
    for (const statement of module?.statements ?? []) {
      if (!ts.isFunctionDeclaration(statement) || !statement.name) continue;
      const name = statement.name.text, kind = operations[name];
      if (kind) direct.set(statement, { kind, boundary: path + "#" + name });
    }
  }
  if (!scan) return { families, interfacesFound, rows, violations };
  const reachableNames = new Set([...methods.keys(), ...direct.keys()].map(decl => noun(decl.name)));
  const boundSourceKinds = new Set(["bind-original", "named-original", "bound-ordinary", "lexical-nomination", "selected-original"]);
  function callName(expr) {
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
    if (ts.isElementAccessExpression(expr)) return noun(expr.argumentExpression);
    return ts.isIdentifier(expr) ? expr.text : undefined;
  }
  for (const file of program.getSourceFiles()) {
    const path = inProduction(file.fileName);
    if (!path || file.isDeclarationFile) continue;
    const visit = node => {
      // Enumerate the actual installed phrase table, not a second list.
      if (path === "hpsg/clause-parser.ts" && ts.isVariableDeclaration(node) &&
          noun(node.name) === "PHRASE_RULES" && node.initializer && ts.isArrayLiteralExpression(node.initializer)) {
        for (const operand of node.initializer.elements)
          families.push({ original: operand.getText(file), kind: "base", ids: [...new Set(registeredIDs(operand, checker))] });
      }
      if (path === "hpsg/clause-parser.ts" && (ts.isCallExpression(node) || ts.isBinaryExpression(node)) &&
          enclosing(node).startsWith("clauseGrammars.")) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === "push" && ts.isIdentifier(node.expression.expression) &&
            node.expression.expression.text === "phraseRules") {
          for (const operand of node.arguments)
            families.push({ original: operand.getText(file), kind: "extension",
              ids: [...new Set(registeredIDs(operand, checker))] });
        } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isElementAccessExpression(node.left) && ts.isIdentifier(node.left.expression) &&
            node.left.expression.text === "phraseRules") {
          families.push({ original: node.right.getText(file), kind: "receiving-variant",
            ids: [...new Set(registeredIDs(node.right, checker))] });
        }
      }
      if (ts.isCallExpression(node)) {
        const symbol = reachableNames.has(callName(node.expression)) || ts.isIdentifier(node.expression)
          ? originalSymbol(checker, checker.getSymbolAtLocation(node.expression)) : undefined;
        let operation;
        for (const d of symbol?.declarations ?? []) {
          operation = methods.get(d) ?? direct.get(d);
          if (operation) break;
        }
        if (!operation && reachableNames.has(callName(node.expression))) {
          const signature = checker.getResolvedSignature(node)?.declaration;
          operation = signature && (methods.get(signature) ?? direct.get(signature));
        }
        if (operation) {
          const first = node.arguments[0];
          const binding = first && boundSourceKinds.has(operation.kind)
            ? originalSymbol(checker, checker.getSymbolAtLocation(first)) : undefined;
          const original = binding?.declarations?.map(declaredAt).find(Boolean);
          const loc = file.getLineAndCharacterOfPosition(node.getStart(file));
          const named = operation.kind === "named-original" || operation.kind === "lexical-nomination" ||
            operation.kind === "selected-original" || operation.boundary.endsWith("#compileDaughterPlan");
          const ids = named ? [...new Set(registeredIDs(first, checker))] : [];
          rows.push({ ...operation, file: path, line: loc.line + 1, caller: enclosing(node), original,
            registeredIDs: ids.length ? ids : undefined,
            dynamicOriginal: named && !ids.length || operation.kind === "bound-ordinary" || undefined });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  for (const name of Object.keys(interfaces))
    if (!interfacesFound.includes(name)) violations.push(signature + ": missing consuming interface " + name);
  if (!families.length) violations.push("No installed phrase family table found");
  const staticOwnerEdges = new Map(), dynamicOccurrences = [];
  for (const row of rows) {
    if (row.dynamicOriginal) dynamicOccurrences.push({ file: row.file, line: row.line, boundary: row.boundary, original: row.original });
    const where = row.file + "#" + row.caller;
    for (const id of row.registeredIDs ?? []) {
      const key = JSON.stringify([where, row.boundary, id]);
      const value = staticOwnerEdges.get(key);
      if (value) value.occurrences++;
      else staticOwnerEdges.set(key, { caller: where, boundary: row.boundary, id, occurrences: 1 });
    }
  }
  return { families, interfacesFound, rows, staticOwnerEdges: [...staticOwnerEdges.values()], dynamicOccurrences, violations };
}
