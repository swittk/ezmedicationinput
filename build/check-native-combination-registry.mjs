import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { nativeActionRefinementInventory, nativeActionRefinementOwnershipViolations } from "./check-native-action-refinement-ownership.mjs";
import { nativeOwnershipConsumerInventory } from "./native-ownership-consumers.mjs";
import { nativeOwnershipPublicationInventory } from "./native-ownership-publication.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = resolve(root, "src");
const registry = resolve(app, "hpsg/native-combination-registry.ts");
const incidence = resolve(app, "hpsg/daughter-role-incidence.ts");
const signature = resolve(app, "hpsg/signature.ts");
const actionOrigin = resolve(app, "action-origin.ts");
const actionBinding = resolve(app, "hpsg/action-binding.ts");
const actionAuthorityConstructors = new Map([
  ["recordSelectedActionRefinement", new Set(["selectActionArguments", "selectActionArgument", "bindEvent"])],
  ["replaceSelectedActionEvents", new Set(["extendLocalDuration", "completePreparedMaterialClock", "bindSelectedActionEvents"])],
  ["publishSelectedActionIndication", new Set(["selectLocalActionAdjuncts"])]
]);
const daughterCompiler = resolve(app, "hpsg/daughter-relation.ts");
const selectedOperands = resolve(app, "hpsg/selected-operands.ts");
const growthSpec = resolve(root, "test/native-combination-growth.spec.ts");
const trustedDaughterDispatchers = new Set(["compileDaughterPlan", "publishNominatedDaughter", "sameRegisteredDaughterProduction"]);

function literalProperty(node, checker) {
  if (ts.isStringLiteralLike(node)) return node.text;
  const type = checker.getTypeAtLocation(node);
  if (type.isStringLiteral()) return type.value;
  if (!ts.isIdentifier(node)) return;
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
  const init = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer;
  if (init && ts.isStringLiteralLike(init)) return init.text;
}

function unalias(symbol, checker) {
  while (symbol?.flags & ts.SymbolFlags.Alias) {
    const target = checker.getAliasedSymbol(symbol);
    if (target === symbol) break;
    symbol = target;
  }
  return symbol;
}

/** These existing grammar operations must take their source relation
 * from one registered strategy. A name, import or local reimplementation
 * is not the same receiver. */
const scheduledPositionConsumers = [
  ["hpsg/utterance.ts", "transferScalarReceiving"],
  ["hpsg/utterance.ts", "boundTimeJoin"],
  ["hpsg/action-scope.ts", "clockPositionChoice"]
];

function missingScheduledPositionReceipts(program, checker) {
  const checks = new Map(scheduledPositionConsumers.map(([file, receiver]) =>
    [receiver, { file: resolve(app, file), seen: false }]));
  function hasReceipt(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "run") {
      const strategy = node.expression.expression;
      if (ts.isPropertyAccessExpression(strategy) && strategy.name.text === "scheduledPositionRelation" &&
          unalias(checker.getSymbolAtLocation(strategy.name), checker)?.declarations?.some(d =>
            resolve(d.getSourceFile().fileName) === registry)) return true;
    }
    return ts.forEachChild(node, child => hasReceipt(child) || undefined) === true;
  }
  for (const file of new Set([...checks.values()].map(check => check.file))) {
    const source = program.getSourceFile(file);
    for (const statement of source?.statements ?? []) {
      if (!ts.isFunctionDeclaration(statement) || !statement.body) continue;
      const check = checks.get(statement.name?.text);
      if (check?.file === file) check.seen = hasReceipt(statement.body);
    }
  }
  const rejected = [];
  for (const [receiver, check] of checks)
    if (!check.seen) rejected.push(relative(root, check.file) + ": " + receiver + " must consume the registered scheduledPositionRelation");
  return rejected;
}

function unwrapInventoryExpression(expr) {
  while (expr && (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) ||
      ts.isSatisfiesExpression(expr) || ts.isTypeAssertionExpression(expr) ||
      ts.isNonNullExpression(expr)))
    expr = expr.expression;
  return expr;
}

function propertyNameText(name) {
  if (name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)))
    return name.text;
}

/** Enumerate the actual declared strategy table from the registry source.
 * Do not maintain a second hand-written list in the build checker. */
export function nativeCombinationStrategyInventory(program) {
  const source = program.getSourceFile(registry);
  if (!source) throw new TypeError("Missing native combination registry source");
  const names = [], violations = [];
  const callers = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
        node.name.text === "nativeCombinationStrategies" && node.initializer) {
      const table = unwrapInventoryExpression(node.initializer);
      if (!ts.isObjectLiteralExpression(table)) {
        violations.push("nativeCombinationStrategies must be an object literal");
        return;
      }
      for (const property of table.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = propertyNameText(property.name);
        if (!name) continue;
        names.push(name);
        const initializer = unwrapInventoryExpression(property.initializer);
        if (!ts.isCallExpression(initializer) || !ts.isIdentifier(initializer.expression) ||
            initializer.expression.text !== "declareStrategy") {
          violations.push("native combination strategy " + name + " must use declareStrategy");
          continue;
        }
        const declaration = initializer.arguments[0] &&
          unwrapInventoryExpression(initializer.arguments[0]);
        const fields = new Set();
        if (declaration && ts.isObjectLiteralExpression(declaration)) {
          for (const field of declaration.properties) {
            if (!ts.isPropertyAssignment(field)) continue;
            const key = propertyNameText(field.name);
            const value = unwrapInventoryExpression(field.initializer);
            if (key && ts.isStringLiteralLike(value) && value.text.trim()) fields.add(key);
          }
        }
        for (const field of ["partners", "distinction", "sharing", "growth"])
          if (!fields.has(field))
            violations.push("native combination strategy " + name + " must declare nonempty " + field);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!names.length) violations.push("native combination registry declares no strategies");
  const unique = new Set();
  for (const name of names) {
    if (unique.has(name)) violations.push("duplicate native combination strategy: " + name);
    unique.add(name);
  }
  function merge(target, values) {
    for (const value of values) target.add(value);
    return target;
  }
  function expressionStrategies(expr, aliases) {
    expr = unwrapInventoryExpression(expr);
    const found = new Set();
    if (!expr) return found;
    if (ts.isIdentifier(expr)) return new Set(aliases.get(expr.text) ?? []);
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) &&
        expr.expression.text === "nativeCombinationStrategies" && unique.has(expr.name.text))
      return new Set([expr.name.text]);
    if (ts.isConditionalExpression(expr))
      return merge(merge(found, expressionStrategies(expr.whenTrue, aliases)),
        expressionStrategies(expr.whenFalse, aliases));
    if (ts.isBinaryExpression(expr) &&
        [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind))
      return merge(merge(found, expressionStrategies(expr.left, aliases)),
        expressionStrategies(expr.right, aliases));
    return found;
  }
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile) continue;
    const path = resolve(file.fileName);
    if (!path.startsWith(app + "/") || path === registry) continue;
    // Synthetic fixtures exercise the checker itself; they are not production callers.
    if (/(^|\/)__[^/]+\.tsx?$/.test(path)) continue;
    const aliases = new Map();
    const declarations = [];
    function collect(node) {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        declarations.push(node);
        const found = expressionStrategies(node.initializer, aliases);
        if (found.size) aliases.set(node.name.text, found);
      }
      ts.forEachChild(node, collect);
    }
    collect(file);
    // Resolve aliases that refer to another local alias, e.g. conditional joins.
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (const declaration of declarations) {
        const name = declaration.name.text;
        const found = expressionStrategies(declaration.initializer, aliases);
        const previous = aliases.get(name);
        if (found.size && (!previous || found.size !== previous.size ||
            [...found].some(value => !previous.has(value)))) {
          aliases.set(name, found);
          changed = true;
        }
      }
      if (!changed) break;
    }
    function callerLine(node) {
      const start = node.getStart(file);
      const { line } = file.getLineAndCharacterOfPosition(start);
      return relative(root, path) + ":" + (line + 1);
    }
    function scan(node) {
      if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) &&
          node.expression.text === "nativeCombinationStrategies")
        violations.push(callerLine(node) + ": dynamic nativeCombinationStrategies access bypasses the registered caller inventory");
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === "run") {
        const selected = expressionStrategies(node.expression.expression, aliases);
        for (const name of selected) {
          let entry = callers.get(name);
          if (!entry) callers.set(name, entry = []);
          const line = callerLine(node);
          if (!entry.includes(line)) entry.push(line);
        }
      }
      ts.forEachChild(node, scan);
    }
    scan(file);
  }
  for (const name of names) {
    const entries = callers.get(name) ?? [];
    if (!entries.length)
      violations.push("native combination strategy " + name + " has no production caller");
  }
  return {
    names, violations,
    callers: Object.fromEntries(names.map(name => [name, (callers.get(name) ?? []).slice().sort()]))
  };
}

/** Every strategy declares whether a real parse reaches its production
 * caller or only its direct unit contract. Missing and nonliteral values
 * stay enumerable so the growth gate can flag them before a silent gap.
 * This reads only the declaration table and leaves caller mapping to the
 * inventory above. */
function nativeCombinationCoverageDeclarations(program) {
  const source = program.getSourceFile(registry);
  if (!source) throw new TypeError("Missing native combination registry source");
  const declarations = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
        node.name.text === "nativeCombinationStrategies" && node.initializer) {
      const table = unwrapInventoryExpression(node.initializer);
      if (!ts.isObjectLiteralExpression(table)) return;
      for (const property of table.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = propertyNameText(property.name);
        if (!name) continue;
        const initializer = unwrapInventoryExpression(property.initializer);
        if (!ts.isCallExpression(initializer) || !ts.isIdentifier(initializer.expression) ||
            initializer.expression.text !== "declareStrategy") continue;
        declarations.set(name, null);
        const declaration = initializer.arguments[0] &&
          unwrapInventoryExpression(initializer.arguments[0]);
        if (!declaration || !ts.isObjectLiteralExpression(declaration)) continue;
        for (const field of declaration.properties) {
          if (!ts.isPropertyAssignment(field) || propertyNameText(field.name) !== "coverage") continue;
          const value = unwrapInventoryExpression(field.initializer);
          declarations.set(name, ts.isStringLiteralLike(value) ? value.text : undefined);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return declarations;
}

function growthLastFunction(call) {
  for (let index = call.arguments.length - 1; index >= 0; index--) {
    const argument = unwrapInventoryExpression(call.arguments[index]);
    if (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) return argument;
  }
}

/** Classify an executed Vitest case or suite invocation. A bare `it`/`test`
 * or an applied `.each` table is executable; `.skip`, `.todo`, `.fails`,
 * conditional and `.only` invocations do not prove CI execution. */
function growthCaseKind(call) {
  let callee = call.expression, root, modifier;
  if (ts.isCallExpression(callee)) {
    const factory = unwrapInventoryExpression(callee.expression);
    if (!ts.isPropertyAccessExpression(factory) || !ts.isIdentifier(factory.expression) ||
        factory.name.text !== "each" && factory.name.text !== "for") return;
    root = factory.expression.text;
    modifier = "each";
  } else if (ts.isIdentifier(callee)) {
    root = callee.text;
    modifier = "none";
  } else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
    root = callee.expression.text;
    modifier = callee.name.text;
  } else return;
  if (root !== "it" && root !== "test" && root !== "describe" && root !== "suite") return;
  return { suite: root === "describe" || root === "suite", modifier };
}

function growthDirectRun(call, registered) {
  const callee = unwrapInventoryExpression(call.expression);
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.name) ||
      callee.name.text !== "run") return;
  const target = unwrapInventoryExpression(callee.expression);
  if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression) &&
      target.expression.text === "nativeCombinationStrategies" && registered.has(target.name.text))
    return target.name.text;
  if (ts.isElementAccessExpression(target) && ts.isIdentifier(target.expression) &&
      target.expression.text === "nativeCombinationStrategies" &&
      ts.isStringLiteralLike(target.argumentExpression) &&
      registered.has(target.argumentExpression.text)) return target.argumentExpression.text;
}

const growthWorkCounter = /(?:attempt(?:s|ed)?|retain(?:ed)?|visit(?:s|ed)?|calls?|totalAttempts|totalRetained)$/i;
function growthReferencesWork(expression) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (ts.isIdentifier(node) && growthWorkCounter.test(node.text)) { found = true; return; }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) &&
        growthWorkCounter.test(node.name.text)) { found = true; return; }
    if (ts.isStringLiteralLike(node) && growthWorkCounter.test(node.text)) { found = true; return; }
    ts.forEachChild(node, visit);
  }
  visit(expression);
  return found;
}

function growthScanFacts(node, registered) {
  const direct = new Set(), called = new Set(), identifiers = new Set(), properties = new Set();
  let expectCount = 0, workExpect = false, assignsRun = false;
  function visit(current) {
    if (ts.isIdentifier(current)) identifiers.add(current.text);
    if (ts.isPropertyAccessExpression(current) && ts.isIdentifier(current.name)) properties.add(current.name.text);
    if (ts.isBinaryExpression(current) &&
        current.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        current.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const left = unwrapInventoryExpression(current.left);
      if (ts.isPropertyAccessExpression(left) && left.name.text === "run") assignsRun = true;
      if (ts.isElementAccessExpression(left) && ts.isStringLiteralLike(left.argumentExpression) &&
          left.argumentExpression.text === "run") assignsRun = true;
    }
    if (ts.isCallExpression(current)) {
      const callee = unwrapInventoryExpression(current.expression);
      if (ts.isIdentifier(callee)) called.add(callee.text);
      else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)) called.add(callee.name.text);
      if (ts.isIdentifier(callee) && callee.text === "expect") {
        expectCount++;
        if (current.arguments.some(argument => growthReferencesWork(argument))) workExpect = true;
      }
      const name = growthDirectRun(current, registered);
      if (name) direct.add(name);
    }
    ts.forEachChild(current, visit);
  }
  visit(node);
  return { direct, called, identifiers, properties, expectCount, workExpect, assignsRun };
}

function growthExecutableCases(sourceFile) {
  const executable = [];
  let focused = 0;
  function visit(node, active) {
    if (ts.isCallExpression(node)) {
      const kind = growthCaseKind(node);
      if (kind) {
        if (kind.modifier === "only") focused++;
        const executed = active && (kind.modifier === "none" || kind.modifier === "each" ||
          kind.modifier === "sequential" || kind.modifier === "concurrent");
        if (kind.suite) {
          const callback = growthLastFunction(node);
          if (callback) visit(callback.body, executed);
          return;
        }
        const callback = growthLastFunction(node);
        if (callback && executed) executable.push(callback.body);
        return;
      }
    }
    ts.forEachChild(node, child => visit(child, active));
  }
  visit(sourceFile, true);
  return { executable, focused };
}

function growthHelperFacts(sourceFile, registered) {
  const helpers = new Map();
  function record(name, node) {
    const facts = growthScanFacts(node, registered);
    facts.observes = facts.identifiers.has("nativeCombinationStrategies") &&
      facts.identifiers.has("nativeCombinationGrowthCoverage") &&
      facts.assignsRun && (facts.called.has("apply") || facts.called.has("call"));
    facts.completeOutput = facts.called.has("parseSig") &&
      facts.called.has("importCanonicalCourse") && facts.called.has("toFhirR5Dosages") &&
      facts.identifiers.has("leftoverText") && facts.called.has("expect");
    helpers.set(name, facts);
  }
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) record(node.name.text, node);
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrapInventoryExpression(node.initializer);
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) record(node.name.text, init);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return helpers;
}

/** Every declared strategy must have an executable growth case that calls
 * its registered method and asserts work counts. The integration case must
 * also observe the registered methods and assert complete canonical/R5 output.
 * Coverage names alone never satisfy this gate. */
export function nativeCombinationGrowthCoverageViolations(program, growthSourceText) {
  const inventory = nativeCombinationStrategyInventory(program);
  const violations = [...inventory.violations];
  const coverageDeclarations = nativeCombinationCoverageDeclarations(program);
  for (const name of inventory.names) {
    const coverage = coverageDeclarations.get(name);
    if (!coverageDeclarations.has(name) || coverage === null) {
      violations.push("native combination strategy " + name +
        " must declare coverage as native-parse or direct-unit-only");
      continue;
    }
    if (coverage !== "native-parse" && coverage !== "direct-unit-only")
      violations.push("native combination strategy " + name + " has invalid coverage: " +
        (coverage === undefined ? "non-string" : coverage));
  }
  const text = growthSourceText ?? ts.sys.readFile(growthSpec);
  if (!text) {
    violations.push("missing native combination growth spec: test/native-combination-growth.spec.ts");
    return violations;
  }
  const source = ts.createSourceFile(growthSpec, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let covered;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
        node.name.text === "nativeCombinationGrowthCoverage" && node.initializer) {
      const value = unwrapInventoryExpression(node.initializer);
      if (ts.isArrayLiteralExpression(value))
        covered = value.elements.map(element => {
          const item = unwrapInventoryExpression(element);
          return ts.isStringLiteral(item) ? item.text : undefined;
        });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!covered) {
    violations.push("missing nativeCombinationGrowthCoverage array in test/native-combination-growth.spec.ts");
    return violations;
  }
  const registered = new Set(inventory.names), seen = new Set();
  for (const name of covered) {
    if (!name) {
      violations.push("nativeCombinationGrowthCoverage must contain only strategy name strings");
      continue;
    }
    if (seen.has(name)) violations.push("duplicate native combination growth coverage: " + name);
    seen.add(name);
    if (!registered.has(name)) violations.push("stale native combination growth coverage: " + name);
  }
  for (const name of inventory.names)
    if (!seen.has(name)) violations.push("missing native combination growth coverage: " + name);

  const { executable, focused } = growthExecutableCases(source);
  if (focused) violations.push("native combination growth spec must not use focused (.only) test or suite cases");
  const helpers = growthHelperFacts(source, registered);
  const directCases = new Map();
  let observedCompleteWorkCase = false;
  for (const body of executable) {
    const facts = growthScanFacts(body, registered);
    for (const name of facts.direct) {
      let cases = directCases.get(name);
      if (!cases) directCases.set(name, cases = []);
      cases.push(facts);
    }
    if (facts.direct.size && !facts.expectCount)
      violations.push("native combination growth case has strategy calls but no assertion: " +
        [...facts.direct].sort().join(", "));
    if (facts.expectCount && facts.workExpect) {
      const observes = facts.assignsRun || [...facts.called].some(name => helpers.get(name)?.observes);
      const complete = [...facts.called].some(name => helpers.get(name)?.completeOutput);
      if (observes && complete) observedCompleteWorkCase = true;
    }
  }
  for (const name of inventory.names) {
    const cases = directCases.get(name) ?? [];
    if (!cases.length) {
      violations.push("missing executable native combination growth case: " + name);
      continue;
    }
    if (!cases.some(facts => facts.expectCount && facts.workExpect))
      violations.push("native combination growth case for " + name + " must assert observed work counts");
  }
  if (!observedCompleteWorkCase)
    violations.push("native combination growth spec must include an executable integration case that observes strategy method runs and asserts work counts with complete canonical/R5 output");
  return violations;
}

/* Registered partner-selection provenance.
 *
 * Every pair handed to the shared native-daughter boundary -- the named
 * registeredNativeDaughter entry and the compiled/ordered plan.combine
 * methods -- needs a registered origin:
 *   - a fixed pair (neither operand derives from an enumeration binding);
 *   - a sequential fold (left and right share an origin or one origin
 *     depends on the other);
 *   - partners selected by a registered native combination provider
 *     (the strategies in native-combination-registry.ts and the closed
 *     product reducers in closed-native-product.ts).
 * Independent iteration origins crossing the boundary form an unrestricted
 * all-pairs product. Provenance follows bound operand symbols, enclosing
 * loops/callbacks and helper parameter flow, never loop or helper names.
 */
const registeredPartnerProviderFiles = new Set([
  resolve(app, "hpsg/closed-native-product.ts"),
  registry
]);
const boundaryImplementationFiles = new Set([daughterCompiler, selectedOperands]);

function unregisteredPartnerEnumerations(program, checker) {
  const rejected = [];
  const reported = new Set();
  const sourceFiles = program.getSourceFiles().filter(file =>
    !file.isDeclarationFile && /\.tsx?$/.test(file.fileName) &&
    !relative(app, resolve(file.fileName)).startsWith(".."));

  function fail(node, message) {
    if (reported.has(node)) return;
    reported.add(node);
    const file = node.getSourceFile();
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
    rejected.push(relative(root, resolve(file.fileName)) + ":" + (line + 1) + ":" + (character + 1) + ": " + message);
  }
  function unaliasLocal(symbol) { return unalias(symbol, checker); }
  function isFunctionLike(node) {
    return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) || ts.isMethodDeclaration(node);
  }
  function isFromFile(node, fileName) {
    return resolve(node.getSourceFile().fileName) === fileName;
  }
  function isAssignmentOperator(kind) {
    return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
  }
  function unwrapExpression(expr) {
    while (expr && (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) ||
        ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr) ||
        ts.isSatisfiesExpression(expr)))
      expr = expr.expression;
    return expr;
  }
  const calleeSymbolCache = new Map();
  function calleeSymbol(call) {
    if (calleeSymbolCache.has(call)) return calleeSymbolCache.get(call) ?? undefined;
    let symbol;
    if (ts.isIdentifier(call.expression))
      symbol = unaliasLocal(checker.getSymbolAtLocation(call.expression));
    else if (ts.isPropertyAccessExpression(call.expression))
      symbol = unaliasLocal(checker.getSymbolAtLocation(call.expression.name));
    calleeSymbolCache.set(call, symbol ?? null);
    return symbol;
  }
  function isBoundaryCombineSymbol(symbol) {
    return unaliasLocal(symbol)?.declarations?.some(declaration => {
      const file = resolve(declaration.getSourceFile().fileName);
      if (file !== daughterCompiler && file !== selectedOperands) return false;
      return !(ts.isMethodSignature(declaration) && ts.isInterfaceDeclaration(declaration.parent) &&
        declaration.parent.name?.text === "PhraseBody");
    }) === true;
  }
  function isBoundaryCombineProperty(expr) {
    if (ts.isPropertyAccessExpression(expr) && expr.name.text === "combine")
      return isBoundaryCombineSymbol(checker.getSymbolAtLocation(expr.name));
    if (ts.isElementAccessExpression(expr) && literalProperty(expr.argumentExpression, checker) === "combine")
      return isBoundaryCombineSymbol(checker.getPropertyOfType(checker.getTypeAtLocation(expr.expression), "combine"));
    return false;
  }
  function boundaryFromCalleeExpression(expr) {
    expr = unwrapExpression(expr);
    if (!expr) return false;
    if (isBoundaryCombineProperty(expr)) return true;
    if (ts.isBinaryExpression(expr)) {
      const kind = expr.operatorToken.kind;
      if (isAssignmentOperator(kind)) return boundaryFromCalleeExpression(expr.right);
      if (kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken ||
          kind === ts.SyntaxKind.QuestionQuestionToken)
        return boundaryFromCalleeExpression(expr.left) || boundaryFromCalleeExpression(expr.right);
      return false;
    }
    if (ts.isConditionalExpression(expr))
      return boundaryFromCalleeExpression(expr.whenTrue) || boundaryFromCalleeExpression(expr.whenFalse);
    return false;
  }
  function isRegisteredDaughterCall(call) {
    const symbol = calleeSymbol(call);
    return symbol?.declarations?.some(declaration =>
      ts.isFunctionDeclaration(declaration) && declaration.name?.text === "registeredNativeDaughter" &&
      isFromFile(declaration, daughterCompiler)) === true;
  }
  const boundaryKindCache = new Map();
  function boundaryKind(call) {
    if (boundaryKindCache.has(call)) return boundaryKindCache.get(call);
    let kind;
    if (isRegisteredDaughterCall(call)) kind = "daughter";
    else if (boundaryFromCalleeExpression(call.expression)) kind = "combine";
    boundaryKindCache.set(call, kind);
    return kind;
  }
  function pairArguments(call, kind) {
    return kind === "daughter" ? [call.arguments[2], call.arguments[3]] : [call.arguments[0], call.arguments[1]];
  }
  function isRegistryStrategyRun(call) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "run") return false;
    const strategy = callee.expression;
    if (!ts.isPropertyAccessExpression(strategy) || !ts.isIdentifier(strategy.expression)) return false;
    const symbol = unaliasLocal(checker.getSymbolAtLocation(strategy.expression));
    return symbol?.declarations?.some(declaration =>
      resolve(declaration.getSourceFile().fileName) === registry) === true;
  }
  const callbackProviderCache = new Map();
  function isRegisteredCallbackProvider(call) {
    if (callbackProviderCache.has(call)) return callbackProviderCache.get(call);
    const provider = isRegistryStrategyRun(call) || isProviderSymbol(calleeSymbol(call));
    callbackProviderCache.set(call, provider);
    return provider;
  }
  const providerSymbolCache = new Map();
  const functionInfoBySymbolCache = new Map();
  function functionInfoForSymbol(symbol, seen) {
    symbol = unaliasLocal(symbol);
    if (!symbol) return undefined;
    if (functionInfoBySymbolCache.has(symbol)) return functionInfoBySymbolCache.get(symbol);
    if (seen?.has(symbol)) return undefined;
    const active = seen ?? new Set();
    active.add(symbol);
    let result;
    for (const declaration of symbol.declarations ?? []) {
      if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) {
        result = infoFor(declaration);
        break;
      }
      if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
        if (isFunctionLike(declaration.initializer)) {
          result = infoFor(declaration.initializer);
          break;
        }
        const init = unwrapExpression(declaration.initializer);
        if (init && ts.isIdentifier(init)) {
          result = functionInfoForSymbol(unaliasLocal(checker.getSymbolAtLocation(init)), active);
          if (result) break;
        }
      }
    }
    functionInfoBySymbolCache.set(symbol, result);
    return result;
  }
  /** A callback provider is either declared by the registry/closed product
   * module or delegates one of its callback parameters into such a provider.
   * A local loop helper that merely invokes a callback directly is not one. */
  function isProviderSymbol(symbol, visiting = new Set()) {
    symbol = unaliasLocal(symbol);
    if (!symbol) return false;
    if (providerSymbolCache.has(symbol)) return providerSymbolCache.get(symbol);
    if (visiting.has(symbol)) return false;
    visiting.add(symbol);
    let provider = symbol.declarations?.some(declaration =>
      registeredPartnerProviderFiles.has(resolve(declaration.getSourceFile().fileName))) === true;
    if (!provider) {
      for (const declaration of symbol.declarations ?? []) {
        if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) continue;
        const init = unwrapExpression(declaration.initializer);
        if (ts.isIdentifier(init)) {
          const target = unaliasLocal(checker.getSymbolAtLocation(init));
          if (target && target !== symbol && isProviderSymbol(target, visiting)) {
            provider = true;
            break;
          }
        }
      }
    }
    if (!provider) {
      const info = functionInfoForSymbol(symbol);
      const body = info?.node.body;
      if (body && !boundaryImplementationFiles.has(resolve(info.node.getSourceFile().fileName))) {
        const params = new Set(info.params.flat());
        let forwarded = false;
        function scan(node) {
          if (forwarded) return;
          if (node !== body && isFunctionLike(node)) return;
          if (ts.isCallExpression(node)) {
            let calleeProvider = isRegistryStrategyRun(node);
            if (!calleeProvider) {
              const callee = calleeSymbol(node);
              if (callee && callee !== symbol) calleeProvider = isProviderSymbol(callee, visiting);
            }
            if (calleeProvider) {
              for (const argument of node.arguments) {
                const arg = unwrapExpression(argument);
                if (!arg || !ts.isIdentifier(arg)) continue;
                const argSymbol = unaliasLocal(checker.getSymbolAtLocation(arg));
                if (argSymbol && params.has(argSymbol)) {
                  forwarded = true;
                  return;
                }
              }
            }
          }
          ts.forEachChild(node, scan);
        }
        scan(body);
        provider = forwarded;
      }
    }
    visiting.delete(symbol);
    providerSymbolCache.set(symbol, provider);
    return provider;
  }

  function mentionsCombineMember(expr) {
    expr = unwrapExpression(expr);
    if (!expr) return false;
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text === "combine";
    if (ts.isElementAccessExpression(expr))
      return ts.isStringLiteralLike(expr.argumentExpression) && expr.argumentExpression.text === "combine";
    if (ts.isBinaryExpression(expr)) {
      const kind = expr.operatorToken.kind;
      if (isAssignmentOperator(kind) || kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken)
        return mentionsCombineMember(expr.left) || mentionsCombineMember(expr.right);
      return false;
    }
    if (ts.isConditionalExpression(expr))
      return mentionsCombineMember(expr.whenTrue) || mentionsCombineMember(expr.whenFalse);
    return false;
  }
  function simpleCalleeName(expr) {
    if (ts.isIdentifier(expr)) return expr.text;
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.name)) return expr.name.text;
    return undefined;
  }

  const callsByCalleeName = new Map();
  const boundaryCandidates = [];
  const importAliasesByOriginal = new Map();
  const functionAliasesByOriginal = new Map();
  function addCalleeName(name, call) {
    let calls = callsByCalleeName.get(name);
    if (!calls) callsByCalleeName.set(name, calls = []);
    calls.push(call);
  }
  for (const file of sourceFiles) {
    function collect(node) {
      if (ts.isCallExpression(node)) {
        const name = simpleCalleeName(node.expression);
        if (name) addCalleeName(name, node);
        if ((ts.isIdentifier(node.expression) && node.expression.text === "registeredNativeDaughter") ||
            mentionsCombineMember(node.expression)) boundaryCandidates.push(node);
      } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const init = unwrapExpression(node.initializer);
        if (init && ts.isIdentifier(init)) {
          let aliases = functionAliasesByOriginal.get(init.text);
          if (!aliases) functionAliasesByOriginal.set(init.text, aliases = []);
          aliases.push({ name: node.name.text, target: init });
        }
      } else if (ts.isImportSpecifier(node) && node.propertyName && ts.isIdentifier(node.propertyName)) {
        let list = importAliasesByOriginal.get(node.propertyName.text);
        if (!list) importAliasesByOriginal.set(node.propertyName.text, list = []);
        list.push(node);
      }
      ts.forEachChild(node, collect);
    }
    collect(file);
  }
  const uniqueBoundaryCandidates = [...new Set(boundaryCandidates)];

  function bindingIdentifiers(name) {
    const out = [];
    function visit(node) {
      if (!node) return;
      if (ts.isIdentifier(node)) out.push(node);
      else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node))
        for (const element of node.elements)
          if (ts.isBindingElement(element)) visit(element.name);
    }
    visit(name);
    return out;
  }
  function symbolsOfName(name) {
    const out = [];
    for (const id of bindingIdentifiers(name)) {
      const symbol = unaliasLocal(checker.getSymbolAtLocation(id));
      if (symbol) out.push(symbol);
    }
    return out;
  }
  function updateSymbolsIn(node) {
    const out = [];
    function scan(current) {
      if (!current || isFunctionLike(current)) return;
      if (ts.isBinaryExpression(current) && isAssignmentOperator(current.operatorToken.kind) &&
          ts.isIdentifier(current.left)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(current.left));
        if (symbol) out.push(symbol);
      }
      if ((ts.isPrefixUnaryExpression(current) || ts.isPostfixUnaryExpression(current)) &&
          (current.operator === ts.SyntaxKind.PlusPlusToken || current.operator === ts.SyntaxKind.MinusMinusToken) &&
          ts.isIdentifier(current.operand)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(current.operand));
        if (symbol) out.push(symbol);
      }
      ts.forEachChild(current, scan);
    }
    scan(node);
    return out;
  }
  const loopBindingsCache = new Map();
  function loopBindings(loop) {
    let cached = loopBindingsCache.get(loop);
    if (cached) return cached;
    const bindings = [];
    if (ts.isForOfStatement(loop) || ts.isForInStatement(loop)) {
      const init = loop.initializer;
      if (ts.isVariableDeclarationList(init)) {
        for (const declaration of init.declarations)
          for (const symbol of symbolsOfName(declaration.name)) bindings.push(symbol);
      } else if (ts.isIdentifier(init)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(init));
        if (symbol) bindings.push(symbol);
      }
    } else if (ts.isForStatement(loop)) {
      const init = loop.initializer;
      if (init && ts.isVariableDeclarationList(init)) {
        for (const declaration of init.declarations)
          for (const symbol of symbolsOfName(declaration.name)) bindings.push(symbol);
      } else if (init && ts.isBinaryExpression(init) && ts.isIdentifier(init.left)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(init.left));
        if (symbol) bindings.push(symbol);
      }
      if (loop.condition) bindings.push(...updateSymbolsIn(loop.condition));
      if (loop.incrementor) bindings.push(...updateSymbolsIn(loop.incrementor));
    } else if (ts.isWhileStatement(loop) || ts.isDoStatement(loop)) {
      bindings.push(...updateSymbolsIn(loop.expression));
      bindings.push(...updateSymbolsIn(loop.statement));
    }
    loopBindingsCache.set(loop, bindings);
    return bindings;
  }
  const callbackParametersCache = new Map();
  function callbackParameters(fn) {
    let cached = callbackParametersCache.get(fn);
    if (cached) return cached;
    const out = [];
    for (const param of fn.parameters ?? []) out.push(symbolsOfName(param.name));
    callbackParametersCache.set(fn, out);
    return out;
  }
  function originKey(file, node, kind) {
    return resolve(file.fileName) + ":" + node.pos + ":" + node.end + ":" + kind;
  }
  function nearestFunction(node) {
    for (let current = node.parent; current; current = current.parent)
      if (isFunctionLike(current)) return current;
    return undefined;
  }
  function functionInfo(node) {
    const params = [];
    for (const param of node.parameters ?? []) params.push(symbolsOfName(param.name));
    return { node, params, writes: new Map(), writesScanned: false, names: undefined };
  }
  const infoByFunction = new Map();
  function infoFor(node) {
    let info = infoByFunction.get(node);
    if (!info) infoByFunction.set(node, info = functionInfo(node));
    return info;
  }
  function scanFunctionWrites(info) {
    if (info.writesScanned) return info.writes;
    info.writesScanned = true;
    const body = info.node.body;
    if (!body) return info.writes;
    const add = (symbol, expression) => {
      let list = info.writes.get(symbol);
      if (!list) info.writes.set(symbol, list = []);
      list.push(expression);
    };
    function scan(node) {
      if (node !== body && isFunctionLike(node)) return;
      if (ts.isVariableDeclaration(node) && node.initializer) {
        for (const id of bindingIdentifiers(node.name)) {
          const symbol = unaliasLocal(checker.getSymbolAtLocation(id));
          if (symbol) add(symbol, node.initializer);
        }
      } else if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind) &&
          ts.isIdentifier(node.left)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(node.left));
        if (symbol) add(symbol, node.right);
      }
      ts.forEachChild(node, scan);
    }
    scan(body);
    return info.writes;
  }
  function paramOf(info, symbol) {
    for (let i = 0; i < info.params.length; i++) if (info.params[i].includes(symbol)) return i;
    return -1;
  }
  function expressionDeps(expression, info, origins, file) {
    const result = { origins: new Set(), params: new Set() };
    if (!expression) return result;
    const visited = new Set();
    function walk(node, fromWrite = false) {
      if (!node || isFunctionLike(node) || ts.isTypeNode(node)) return;
      if (ts.isIdentifier(node)) {
        const symbol = unaliasLocal(checker.getSymbolAtLocation(node));
        if (!symbol) return;
        const active = origins.get(symbol);
        if (active) for (const key of active) result.origins.add(key);
        if (info) {
          const index = paramOf(info, symbol);
          if (index >= 0) result.params.add(index);
          if (!visited.has(symbol)) {
            visited.add(symbol);
            for (const write of scanFunctionWrites(info).get(symbol) ?? []) walk(write, true);
          }
        }
        return;
      }
      if (ts.isPropertyAccessExpression(node)) { walk(node.expression, fromWrite); return; }
      if (ts.isElementAccessExpression(node)) {
        walk(node.expression, fromWrite);
        walk(node.argumentExpression, fromWrite);
        return;
      }
      if (ts.isCallExpression(node)) {
        // A local assigned from a call is a fixed result of that call, not
        // itself an iteration origin for the next boundary operand.
        if (fromWrite) return;
        if (ts.isPropertyAccessExpression(node.expression)) walk(node.expression.expression);
        else if (!ts.isIdentifier(node.expression)) walk(node.expression);
        for (const argument of node.arguments) walk(argument);
        return;
      }
      if (ts.isPropertyAssignment(node)) { walk(node.initializer, fromWrite); return; }
      if (ts.isShorthandPropertyAssignment(node)) { walk(node.name, fromWrite); return; }
      if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node)) { walk(node.expression, fromWrite); return; }
      if (ts.isConditionalExpression(node)) {
        walk(node.condition, fromWrite);
        walk(node.whenTrue, fromWrite);
        walk(node.whenFalse, fromWrite);
        return;
      }
      if (ts.isBinaryExpression(node)) {
        walk(node.left, fromWrite);
        walk(node.right, fromWrite);
        return;
      }
      if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node) ||
          ts.isAwaitExpression(node) || ts.isVoidExpression(node) ||
          ts.isTypeOfExpression(node) || ts.isDeleteExpression(node)) {
        walk(node.operand ?? node.expression, fromWrite);
        return;
      }
      if (ts.isTemplateExpression(node)) {
        walk(node.head, fromWrite);
        for (const span of node.templateSpans) { walk(span.expression, fromWrite); walk(span.literal, fromWrite); }
        return;
      }
      if (ts.isNewExpression(node)) {
        if (fromWrite) return;
        walk(node.expression);
        for (const argument of node.arguments ?? []) walk(argument);
        return;
      }
      if (ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) {
        for (const element of node.properties ?? node.elements) walk(element, fromWrite);
        return;
      }
      ts.forEachChild(node, child => {
        if (!ts.isTypeNode(child) && !isFunctionLike(child)) walk(child, fromWrite);
      });
    }
    walk(expression);
    return result;
  }
  function incomparable(left, right, dependencies) {
    if (!left.size || !right.size) return false;
    const dependsOn = (origin, target, seen = new Set()) => {
      if (seen.has(origin)) return false;
      seen.add(origin);
      for (const dependency of dependencies.get(origin) ?? []) {
        if (dependency === target || dependsOn(dependency, target, seen)) return true;
      }
      return false;
    };
    for (const a of left) for (const b of right) {
      if (a === b || dependsOn(a, b) || dependsOn(b, a)) continue;
      return true;
    }
    return false;
  }
  const activeOriginsCache = new Map();
  function activeOrigins(call, file) {
    let cached = activeOriginsCache.get(call);
    if (cached) return cached;
    const origins = new Map(), dependencies = new Map();
    const add = (symbols, key) => {
      for (const symbol of symbols) {
        let set = origins.get(symbol);
        if (!set) origins.set(symbol, set = new Set());
        set.add(key);
      }
    };
    const frames = [];
    let previous = call;
    for (let current = call.parent; current; previous = current, current = current.parent) {
      if (ts.isForOfStatement(current) || ts.isForInStatement(current) || ts.isForStatement(current) ||
          ts.isWhileStatement(current) || ts.isDoStatement(current)) {
        frames.push({ callback: false, depExpr: current,
          groups: [{ key: originKey(file, current, "loop"), symbols: loopBindings(current) }] });
      } else if (ts.isCallExpression(current) && isFunctionLike(previous) &&
          current.arguments.includes(previous) && !isRegisteredCallbackProvider(current)) {
        frames.push({ callback: true, depExpr: current,
          groups: callbackParameters(previous).map((symbols, index) => ({
            key: originKey(file, previous, "callback") + ":" + index, symbols
          })) });
      }
    }
    frames.reverse();
    const fnNode = nearestFunction(call);
    const info = fnNode ? infoFor(fnNode) : undefined;
    for (const frame of frames) {
      const expressions = frame.callback ? [frame.depExpr]
        : ts.isForStatement(frame.depExpr) ? [
            ...(frame.depExpr.condition ? [frame.depExpr.condition] : []),
            ...(frame.depExpr.initializer && !ts.isVariableDeclarationList(frame.depExpr.initializer) ? [frame.depExpr.initializer] : []),
            ...(frame.depExpr.incrementor ? [frame.depExpr.incrementor] : [])
          ]
        : frame.depExpr.expression ? [frame.depExpr.expression] : [];
      const depends = new Set();
      for (const expression of expressions) {
        const deps = expressionDeps(expression, info, origins, file);
        for (const origin of deps.origins) depends.add(origin);
      }
      for (const group of frame.groups) {
        dependencies.set(group.key, depends);
        add(group.symbols, group.key);
      }
    }
    const result = { origins, dependencies };
    activeOriginsCache.set(call, result);
    return result;
  }

  function baseFunctionNames(info) {
    const node = info.node, out = new Set();
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name) {
      if (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) out.add(node.name.text);
    } else if (node.parent && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
      out.add(node.parent.name.text);
    } else if (node.parent && ts.isPropertyAssignment(node.parent) &&
        (ts.isIdentifier(node.parent.name) || ts.isStringLiteralLike(node.parent.name))) {
      out.add(node.parent.name.text);
    } else if (node.parent && ts.isBinaryExpression(node.parent) && node.parent.right === node &&
        ts.isIdentifier(node.parent.left)) {
      out.add(node.parent.left.text);
    }
    return out;
  }
  function functionSymbol(info) {
    if (info.symbolResolved) return info.symbol;
    info.symbolResolved = true;
    const node = info.node;
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name)
      info.symbol = unaliasLocal(checker.getSymbolAtLocation(node.name));
    else if (node.parent && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name))
      info.symbol = unaliasLocal(checker.getSymbolAtLocation(node.parent.name));
    else if (node.parent && ts.isPropertyAssignment(node.parent) && ts.isIdentifier(node.parent.name))
      info.symbol = unaliasLocal(checker.getSymbolAtLocation(node.parent.name));
    return info.symbol;
  }
  function functionNames(info) {
    if (info.names) return info.names;
    const names = baseFunctionNames(info);
    const symbol = functionSymbol(info);
    if (symbol) {
      for (const name of [...names]) {
        for (const specifier of importAliasesByOriginal.get(name) ?? []) {
          if (unaliasLocal(checker.getSymbolAtLocation(specifier.name)) === symbol)
            names.add(specifier.name.text);
        }
      }
    }
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const name of [...names]) {
        for (const alias of functionAliasesByOriginal.get(name) ?? []) {
          if (names.has(alias.name)) continue;
          const target = unaliasLocal(checker.getSymbolAtLocation(alias.target));
          if (target && functionInfoForSymbol(target) === info) {
            names.add(alias.name);
            expanded = true;
          }
        }
      }
    }
    info.names = [...names];
    return info.names;
  }
  function calleeFunctionInfo(call) {
    return functionInfoForSymbol(calleeSymbol(call));
  }

  const summaries = new Map();
  const summaryKeys = new Map();
  const queue = [];
  function addSummary(info, leftParams, rightParams) {
    if (!leftParams.size || !rightParams.size) return;
    if (!functionNames(info).length) return;
    if (boundaryImplementationFiles.has(resolve(info.node.getSourceFile().fileName))) return;
    const key = [...leftParams].sort((a, b) => a - b).join(",") + "|" +
      [...rightParams].sort((a, b) => a - b).join(",");
    let keys = summaryKeys.get(info);
    if (!keys) summaryKeys.set(info, keys = new Set());
    if (keys.has(key)) return;
    keys.add(key);
    let entries = summaries.get(info);
    if (!entries) summaries.set(info, entries = []);
    entries.push({ leftParams: new Set(leftParams), rightParams: new Set(rightParams) });
    queue.push({ info, leftParams: new Set(leftParams), rightParams: new Set(rightParams) });
  }

  for (const call of uniqueBoundaryCandidates) {
    const kind = boundaryKind(call);
    if (!kind) continue;
    const file = call.getSourceFile();
    const fnNode = nearestFunction(call);
    const info = fnNode ? infoFor(fnNode) : undefined;
    const active = activeOrigins(call, file);
    const [leftExpr, rightExpr] = pairArguments(call, kind);
    const left = expressionDeps(leftExpr, info, active.origins, file);
    const right = expressionDeps(rightExpr, info, active.origins, file);
    if (incomparable(left.origins, right.origins, active.dependencies)) {
      fail(call, "unregistered all-pairs partner enumeration passes independent iteration operands to the " +
        (kind === "daughter" ? "registeredNativeDaughter" : "compiled daughter combine") +
        " boundary; select partners through a registered origin");
    }
    if (info) addSummary(info, left.params, right.params);
  }

  const callSitesCache = new Map();
  function callSitesFor(info) {
    let cached = callSitesCache.get(info);
    if (cached) return cached;
    const calls = [];
    const seen = new Set();
    for (const name of functionNames(info)) {
      for (const call of callsByCalleeName.get(name) ?? []) {
        if (seen.has(call)) continue;
        if (calleeFunctionInfo(call) === info) {
          seen.add(call);
          calls.push(call);
        }
      }
    }
    callSitesCache.set(info, calls);
    return calls;
  }

  for (let at = 0; at < queue.length; at++) {
    const { info, leftParams, rightParams } = queue[at];
    for (const call of callSitesFor(info)) {
      const file = call.getSourceFile();
      const fnNode = nearestFunction(call);
      const callerInfo = fnNode ? infoFor(fnNode) : undefined;
      const active = activeOrigins(call, file);
      const leftOrigins = new Set(), rightOrigins = new Set();
      const callerLeft = new Set(), callerRight = new Set();
      for (const index of leftParams) {
        if (index >= call.arguments.length) continue;
        const deps = expressionDeps(call.arguments[index], callerInfo, active.origins, file);
        for (const origin of deps.origins) leftOrigins.add(origin);
        for (const param of deps.params) callerLeft.add(param);
      }
      for (const index of rightParams) {
        if (index >= call.arguments.length) continue;
        const deps = expressionDeps(call.arguments[index], callerInfo, active.origins, file);
        for (const origin of deps.origins) rightOrigins.add(origin);
        for (const param of deps.params) callerRight.add(param);
      }
      if (incomparable(leftOrigins, rightOrigins, active.dependencies)) {
        fail(call, "unregistered all-pairs partner enumeration reaches the native daughter boundary through a helper; " +
          "pass fixed named operands or a registered selection origin");
      }
      if (callerInfo) addSummary(callerInfo, callerLeft, callerRight);
    }
  }
  return rejected;
}

/** Audit actual bound symbols, not spellings. Aliases, destructuring,
 * imports, callback arguments and literal computed properties retain the
 * same raw operation. Only the registry can name the raw pair iterator. */
export function unregisteredNativeCombinationReferences(program) {
  const checker = program.getTypeChecker();
  const rejected = missingScheduledPositionReceipts(program, checker);
  rejected.push(...unregisteredPartnerEnumerations(program, checker));
  for (const file of program.getSourceFiles()) {
    const name = resolve(file.fileName);
    const local = relative(app, name);
    if (file.isDeclarationFile || local.startsWith("..") || name === registry || name === incidence) continue;
    const namesRaw = file.text.includes("visitDaughterRoleDelta");
    const namesCombine = file.text.includes("combine") || file.text.includes("publishAdmittedChartDaughter") ||
      file.text.includes("publishNominatedDaughter") || file.text.includes("registeredNativeDaughter");
    const canExposeModule = file.text.includes("daughter-role-incidence");
    const actionAuthority = file.text.includes("action-origin") ||
      [...actionAuthorityConstructors.keys()].some(name => file.text.includes(name));
    if (!namesRaw && !canExposeModule && !namesCombine && !actionAuthority) continue;
    function fail(node, message = "use the registered receiverRoleDelta combination strategy instead of the raw iterator") {
      const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
      rejected.push(relative(root, name) + ":" + (line + 1) + ":" + (character + 1) +
        ": " + message);
    }
    const privateModule = specifier => specifier &&
      checker.getSymbolAtLocation(specifier)?.declarations?.some(d => resolve(d.getSourceFile().fileName) === incidence);
    const actionOriginModule = specifier => specifier &&
      checker.getSymbolAtLocation(specifier)?.declarations?.some(d => resolve(d.getSourceFile().fileName) === actionOrigin);
    const actionAuthorityMessage = "name original Action constructors directly; namespace or reflective access cannot export their authority";
    for (const declaration of file.statements) {
      if (ts.isImportDeclaration(declaration) &&
          declaration.importClause?.namedBindings && ts.isNamespaceImport(declaration.importClause.namedBindings)) {
        if (privateModule(declaration.moduleSpecifier)) fail(declaration.importClause.namedBindings);
        if (actionOriginModule(declaration.moduleSpecifier)) fail(declaration.importClause.namedBindings, actionAuthorityMessage);
      }
      if (ts.isExportDeclaration(declaration) && (!declaration.exportClause ||
          ts.isNamespaceExport(declaration.exportClause))) {
        if (privateModule(declaration.moduleSpecifier)) fail(declaration);
        if (actionOriginModule(declaration.moduleSpecifier)) fail(declaration, actionAuthorityMessage);
      }
    }
    if (!namesRaw && !namesCombine && !actionAuthority) continue;
    const isRawDaughter = symbol => unalias(symbol, checker)?.declarations?.some(d =>
      resolve(d.getSourceFile().fileName) === signature && ts.isMethodSignature(d) &&
      d.name.getText() === "combine" && ts.isInterfaceDeclaration(d.parent) && d.parent.name.text === "PhraseBody");
    const compilerCapabilities = new Set(["publishAdmittedChartDaughter", "publishNominatedDaughter"]);
    const calledName = value => value === "visitDaughterRoleDelta" || value === "combine" ||
      value === "registeredNativeDaughter" || compilerCapabilities.has(value) || actionAuthorityConstructors.has(value);
    function trustedDispatch(node) {
      if (name !== daughterCompiler) return false;
      for (let p = node.parent; p; p = p.parent)
        if (ts.isFunctionDeclaration(p)) return trustedDaughterDispatchers.has(p.name?.text);
      return false;
    }
    function inspect(node) {
      let symbol;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0]) {
        if (privateModule(node.arguments[0])) fail(node);
        if (actionOriginModule(node.arguments[0])) fail(node, actionAuthorityMessage);
      }
      if (ts.isIdentifier(node) && calledName(node.text)) {
        symbol = checker.getSymbolAtLocation(node);
        if (node.parent && ts.isShorthandPropertyAssignment(node.parent))
          symbol = checker.getShorthandAssignmentValueSymbol(node.parent) ?? symbol;
      } else if (ts.isElementAccessExpression(node)) {
        const key = literalProperty(node.argumentExpression, checker);
        if (key && calledName(key))
          symbol = checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), key);
      } else if (ts.isBindingElement(node)) {
        // Object destructuring produces a new local binding; observe
        // the original resolved property instead of the binding symbol.
        const owner = node.parent, key = node.propertyName ?? node.name;
        if (ts.isObjectBindingPattern(owner) && (ts.isIdentifier(key) || ts.isStringLiteral(key)) &&
            calledName(key.text)) {
          const declaration = owner.parent;
          const source = declaration.initializer ?? declaration.type ?? owner;
          symbol = checker.getPropertyOfType(checker.getTypeAtLocation(source), key.text);
        }
      }
      if (ts.isCallExpression(node) && node.arguments.length >= 2 && ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === "get" && ts.isIdentifier(node.expression.expression) &&
          node.expression.expression.text === "Reflect" &&
          checker.getSymbolAtLocation(node.expression.name)?.declarations?.some(d => d.getSourceFile().isDeclarationFile)) {
        const key = literalProperty(node.arguments[1], checker);
        if (key && calledName(key)) symbol = checker.getPropertyOfType(checker.getTypeAtLocation(node.arguments[0]), key);
      }
      symbol = unalias(symbol, checker);
      if (symbol?.declarations?.some(d =>
          ts.isFunctionDeclaration(d) && d.name?.text === "registeredNativeDaughter" &&
          resolve(d.getSourceFile().fileName) === daughterCompiler)) {
        const parent = node.parent;
        const imported = ts.isImportSpecifier(parent) && parent.name === node && !parent.propertyName ||
          ts.isExportSpecifier(parent) && parent.name === node && !parent.propertyName ||
          (ts.isFunctionDeclaration(parent) && parent.name === node);
        const called = ts.isCallExpression(parent) && parent.expression === node;
        if (!imported && !called)
          fail(node, "registeredNativeDaughter is only callable as the registered daughter boundary; aliases, callbacks and reflected extraction are not registered partner selections");
      }
      if (symbol?.getName() === "visitDaughterRoleDelta" &&
          symbol.declarations?.some(d => resolve(d.getSourceFile().fileName) === incidence)) fail(node);
      const capability = symbol?.getName();
      const constructors = actionAuthorityConstructors.get(capability);
      if (constructors && name !== actionOrigin &&
          symbol.declarations?.some(d => resolve(d.getSourceFile().fileName) === actionOrigin)) {
        const parent = node.parent, imported = ts.isImportSpecifier(parent) && !parent.propertyName;
        let caller;
        if (ts.isCallExpression(parent) && parent.expression === node) for (let p = parent.parent; p; p = p.parent) {
          if (ts.isFunctionDeclaration(p)) { caller = p.name?.text; break; }
        }
        if (name !== actionBinding || !imported && !constructors.has(caller))
          fail(node, capability + " is only callable by the original Action binding constructors");
      }
      if (compilerCapabilities.has(capability) && name !== daughterCompiler &&
          symbol.declarations?.some(d => resolve(d.getSourceFile().fileName) === daughterCompiler)) {
        const expected = capability === "publishAdmittedChartDaughter" ? "hpsg/chart.ts" : "hpsg/constructions.ts";
        const caller = capability === "publishAdmittedChartDaughter" ? "deduceRule" : "nominatedGuard";
        // A capability cannot be extracted from its one original dispatcher,
        // then smuggled to another collection or re-exported as a callback.
        const imports = ts.isImportSpecifier(node.parent);
        const call = ts.isCallExpression(node.parent) && node.parent.expression === node;
        let dispatcher;
        if (call) for (let p = node.parent; p; p = p.parent) {
          if ((ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p)) && p.name?.getText(file) === caller) {
            dispatcher = ts.isVariableDeclaration(p) ? p.initializer : p;
            break;
          }
        }
        if (local !== expected || !imports && (!call || !dispatcher))
          fail(node, "the chart/nominated dispatch capability is only valid at its original registered producer");
        else if (capability === "publishAdmittedChartDaughter" && call) {
          const args = node.parent.arguments, params = dispatcher.parameters;
          const unwrapped = arg => arg && unwrapInventoryExpression(arg);
          const parameter = (arg, i) => {
            arg = unwrapped(arg);
            return arg && params?.[i] && ts.isIdentifier(arg) &&
              checker.getSymbolAtLocation(arg) === checker.getSymbolAtLocation(params[i].name);
          };
          // Port congruence is only the semantic deduction cache key.
          // The chart must publish the actual sources it just admitted.
          const touchesPair = expr => {
            expr = unwrapped(expr);
            if (!expr) return false;
            if (parameter(expr, 0) || parameter(expr, 1) || parameter(expr, 2)) return true;
            if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) return touchesPair(expr.expression);
            if (ts.isObjectLiteralExpression(expr) || ts.isArrayLiteralExpression(expr))
              return ts.forEachChild(expr, value => touchesPair(value) || undefined) === true;
            if (ts.isShorthandPropertyAssignment(expr)) {
              const value = checker.getShorthandAssignmentValueSymbol(expr);
              return [0, 1, 2].some(i => params?.[i] && value === checker.getSymbolAtLocation(params[i].name));
            }
            if (ts.isPropertyAssignment(expr)) return touchesPair(expr.initializer);
            return false;
          };
          const overwritesPair = expr => {
            if (ts.isBinaryExpression(expr) && expr.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
                expr.operatorToken.kind <= ts.SyntaxKind.LastAssignment && touchesPair(expr.left)) return true;
            if ((ts.isPrefixUnaryExpression(expr) || ts.isPostfixUnaryExpression(expr)) &&
                (expr.operator === ts.SyntaxKind.PlusPlusToken || expr.operator === ts.SyntaxKind.MinusMinusToken) &&
                touchesPair(expr.operand)) return true;
            return ts.forEachChild(expr, child => overwritesPair(child) || undefined) === true;
          };
          if (!parameter(args[1], 1) || !parameter(args[2], 2) || dispatcher.body && overwritesPair(dispatcher.body))
            fail(node, "ordinary publication must use the admitted original left and right daughter parameters");

          // The bound index is the same rule's per-chart lexical owner;
          // an arbitrary compiled index may accept this shape for another rule.
          const index = unwrapped(args[0]), indexBinding = index && checker.getSymbolAtLocation(index)?.valueDeclaration;
          const lookup = indexBinding && ts.isVariableDeclaration(indexBinding) && unwrapped(indexBinding.initializer);
          const method = lookup && ts.isCallExpression(lookup) && lookup.expression;
          const map = method && ts.isPropertyAccessExpression(method) && checker.getSymbolAtLocation(method.expression);
          const owner = map?.valueDeclaration;
          const store = owner && ts.isVariableDeclaration(owner) && unwrapped(owner.initializer);
          let chart;
          for (let outer = dispatcher.parent; outer; outer = outer.parent)
            if (ts.isFunctionDeclaration(outer) && outer.name?.text === "runChartAgenda") { chart = outer; break; }
          const chartContext = chart?.parameters[0] && checker.getSymbolAtLocation(chart.parameters[0].name);
          const isBoundChartIndex = set => {
            const [rule, index] = set.arguments;
            const bound = index && checker.getSymbolAtLocation(index)?.valueDeclaration;
            const constructed = bound && ts.isVariableDeclaration(bound) && unwrapped(bound.initializer);
            if (!constructed || !ts.isNewExpression(constructed) ||
                !unalias(checker.getSymbolAtLocation(constructed.expression), checker)?.declarations?.some(d =>
                  resolve(d.getSourceFile().fileName) === daughterCompiler && d.name?.text === "DaughterRelationIndex"))
              return false;
            const planArg = constructed.arguments?.[0], plan = planArg && checker.getSymbolAtLocation(planArg)?.valueDeclaration;
            const initializer = plan && ts.isVariableDeclaration(plan) && unwrapped(plan.initializer);
            if (!initializer || !ts.isCallExpression(initializer) ||
                !unalias(checker.getSymbolAtLocation(initializer.expression), checker)?.declarations?.some(d =>
                  resolve(d.getSourceFile().fileName) === daughterCompiler && d.name?.text === "compileDaughterPlan") ||
                !rule || !initializer.arguments[0] ||
                checker.getSymbolAtLocation(rule) !== checker.getSymbolAtLocation(initializer.arguments[0]) ||
                !chartContext || !initializer.arguments[1] ||
                checker.getSymbolAtLocation(initializer.arguments[1]) !== chartContext) return false;
            // The existing lexical port refinement may add only ports.
            // A replacement combine, constraint or contextual plan is a
            // different registered owner, even if it has the same shape.
            const symbol = checker.getSymbolAtLocation(plan.name);
            function changedPlan(part) {
              if (ts.isBinaryExpression(part) && part.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
                  part.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
                const left = unwrapped(part.left);
                if (left && checker.getSymbolAtLocation(left) === symbol) {
                  const value = unwrapped(part.right);
                  if (part.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !value || !ts.isObjectLiteralExpression(value) ||
                      value.properties.length !== 2 || !ts.isSpreadAssignment(value.properties[0]) ||
                      checker.getSymbolAtLocation(value.properties[0].expression) !== symbol ||
                      !ts.isPropertyAssignment(value.properties[1]) || value.properties[1].name?.getText(file) !== "ports")
                    return true;
                }
              }
              return ts.forEachChild(part, child => changedPlan(child) || undefined) === true;
            }
            return !changedPlan(plan.parent.parent.parent);
          };
          let founded = false, confined = true;
          function auditChartIndexStore(part) {
            if (ts.isIdentifier(part) && part.text === owner.name.text && checker.getSymbolAtLocation(part) === map && part !== owner.name) {
              const access = part.parent, use = access.parent;
              if (!ts.isPropertyAccessExpression(access) || access.expression !== part ||
                  !ts.isCallExpression(use) || use.expression !== access) confined = false;
              else if (access.name.text === "set") {
                if (isBoundChartIndex(use)) founded = true;
                else confined = false;
              } else if (access.name.text !== "get") confined = false;
            }
            ts.forEachChild(part, auditChartIndexStore);
          }
          if (store && ts.isNewExpression(store) && ts.isIdentifier(store.expression) && store.expression.text === "Map" &&
              ts.isIdentifier(owner.name)) auditChartIndexStore(owner.parent.parent.parent);
          if (!indexBinding || !ts.isVariableDeclarationList(indexBinding.parent) ||
              !(indexBinding.parent.flags & ts.NodeFlags.Const) || !lookup || !ts.isCallExpression(lookup) ||
              !method || !ts.isPropertyAccessExpression(method) || method.name.text !== "get" ||
              !founded || !confined || !parameter(lookup.arguments[0], 0))
            fail(node, "ordinary publication must use the compiled chart index of this admitted rule");
        }
      }
      if (isRawDaughter(symbol) && !ts.isMethodSignature(node.parent) && !trustedDispatch(node))
        fail(node, "use registeredNativeDaughter instead of extracting the raw grammar producer");
      if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && !trustedDispatch(node) &&
          isRawDaughter(checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), "combine")) &&
          !isRawDaughter(checker.getPropertyOfType(checker.getTypeAtLocation(node), "combine")))
        fail(node, "a type cast cannot erase the registered grammar producer's dispatch contract");
      ts.forEachChild(node, inspect);
    }
    inspect(file);
  }
  rejected.push(...nativeActionRefinementOwnershipViolations(program, root, unalias, literalProperty));
  return rejected;
}

export function nativeActionRefinementSourceInventory(program) {
  return nativeActionRefinementInventory(program, root, unalias, literalProperty);
}

export function nativeCombinationAuditProgram(fixtures = new Map()) {
  const configPath = resolve(root, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const host = ts.createCompilerHost(parsed.options);
  const read = host.readFile, exists = host.fileExists, source = host.getSourceFile;
  host.readFile = file => fixtures.get(resolve(file)) ?? read(file);
  host.fileExists = file => fixtures.has(resolve(file)) || exists(file);
  host.getSourceFile = (file, version, ...rest) => fixtures.has(resolve(file))
    ? ts.createSourceFile(file, fixtures.get(resolve(file)), version, true)
    : source(file, version, ...rest);
  const files = parsed.fileNames.filter(file => !relative(app, file).startsWith(".."));
  return ts.createProgram({ rootNames: files.concat([...fixtures.keys()]), options: parsed.options, host });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const program = nativeCombinationAuditProgram();
  const ownershipReport = process.argv.includes("--ownership-consumers");
  const consumers = nativeOwnershipConsumerInventory(program, { scan: ownershipReport });
  const publication = nativeOwnershipPublicationInventory(program);
  const violations = [
    ...unregisteredNativeCombinationReferences(program),
    ...nativeCombinationGrowthCoverageViolations(program),
    ...publication.violations,
    ...consumers.violations
  ];
  if (ownershipReport)
    console.log(JSON.stringify({ combinations: nativeCombinationStrategyInventory(program), consumers, publication }, null, 2));
  for (const line of violations) console.error(line);
  if (violations.length) process.exitCode = 1;
}
