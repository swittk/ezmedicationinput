import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const sourceRoot = fileURLToPath(new URL("../src/", import.meta.url));
const signature = resolve(sourceRoot, "hpsg/signature.ts");
const compiledPlan = resolve(sourceRoot, "hpsg/daughter-relation.ts");

// Actual mutation-bearing boundaries. Observational project/classify do
// not publish a value or execute an original constructor.
const operations = new Map([
  ["HpsgNativePayload", ["compose", "materialize"]],
  ["HpsgCurrentDaughterQuery", ["compose", "transfer"]],
  ["HpsgResultPort", ["current"]],
  ["CompiledConstraintPlan", ["publishedCurrent"]],
]);
const members = new Set([...operations.values()].flat());
const nativeSourceOwner = "hpsg/constraint-forest.ts";

function named(node) {
  return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;
}
function enclosing(node) {
  const names = [];
  for (let here = node.parent; here; here = here.parent)
    if (ts.isFunctionDeclaration(here) || ts.isMethodDeclaration(here)) {
      const name = named(here.name);
      if (name) names.unshift(name);
    }
  return names.join(".");
}
function expression(value) {
  while (value && (ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value))) value = value.expression;
  return value;
}

/** Enforce the actual source-authority entrances, not names of grammatical
 * test cases. A value may enter the native evaluator only through its owning
 * compiled Work/payload. A current output may only refine the exact pair
 * used to establish its constraint. Legitimate original constructors are
 * unaffected; this is a build-time check on the shared dispatcher APIs. */
export function nativeOwnershipPublicationInventory(program) {
  const checker = program.getTypeChecker(), rejected = [], routes = [];
  function memberSymbol(type, property) {
    const value = checker.getNonNullableType(type);
    return checker.getPropertyOfType(value, property) ??
      (value.isIntersection() ? value.types.map(part => memberSymbol(part, property)).find(Boolean) : undefined);
  }
  function owner(symbol, property) {
    const selected = symbol?.declarations?.find(declaration => [signature, compiledPlan].includes(declaration.getSourceFile().fileName) &&
      operations.get(named(declaration.parent.name))?.includes(property));
    return selected && named(selected.parent.name);
  }
  function literal(node) {
    const type = node && checker.getTypeAtLocation(node);
    return type?.isStringLiteral() ? type.value : undefined;
  }
  const normalized = text => text?.replace(/\s+/g, "");
  const sameSyntax = (node, source, file) => normalized(expression(node)?.getText(file)) === normalized(source);
  function propertyName(node) {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (!ts.isElementAccessExpression(node)) return;
    return literal(node.argumentExpression);
  }
  function propertyOf(node, property) {
    if (!property || !members.has(property)) return;
    const receiver = expression(node.expression);
    const raw = receiver && (ts.isAsExpression(receiver) || ts.isTypeAssertionExpression(receiver))
      ? expression(receiver.expression) : receiver;
    const actual = memberSymbol(checker.getTypeAtLocation(receiver), property);
    const prior = raw !== receiver ? memberSymbol(checker.getTypeAtLocation(raw), property) : undefined;
    return owner(actual, property) ?? owner(prior, property);
  }
  function declaredVariable(node, name) {
    const subject = expression(node);
    if (named(subject) !== name) return;
    const declaration = checker.getSymbolAtLocation(subject)?.valueDeclaration;
    return declaration && ts.isVariableDeclaration(declaration) &&
      (declaration.parent.flags & ts.NodeFlags.Const) ? declaration.initializer : undefined;
  }
  function callMatches(call, args, file) {
    return call.arguments.length === args.length &&
      args.every((argument, index) => sameSyntax(call.arguments[index], argument, file));
  }
  function allowed(node, property, family, file, path) {
    const call = node.parent;
    if (!ts.isPropertyAccessExpression(node) || !ts.isCallExpression(call) || call.expression !== node) return false;
    const caller = enclosing(node), receiver = node.expression.getText(file);
    if (family === "HpsgResultPort" && property === "current")
      return path === "hpsg/daughter-relation.ts" && caller === "compileDaughterPlan" &&
        receiver === "constraint.resultPort!" && callMatches(call, ["context", "selected"], file) &&
        ts.isConditionalExpression(call.parent) && call.parent.whenTrue === call &&
        sameSyntax(call.parent.condition, "operation === constraint.resultPort!.currentOperation", file);
    if (path === nativeSourceOwner) {
      if (family === "CompiledConstraintPlan" && property === "publishedCurrent") {
        if (caller === "constraintCurrentQuery.compose") return receiver === "edge.mother!.producer!.plan.constraint" &&
          sameSyntax(declaredVariable(call.arguments[1], "active"), "edge.active", file) &&
          callMatches(call, ["query.operation", "active"], file);
        if (caller === "constraintCurrentQuery.current") return receiver === "value.row.node.producer!.plan.constraint" &&
          sameSyntax(declaredVariable(call.arguments[1]?.expression, "edge"), "value.arm!.edge", file) &&
          callMatches(call, ["value.row.query.operation", "edge.active"], file);
      }
      if (family === "HpsgNativePayload" && property === "compose" &&
          caller === "constraintForest.buildFamily.buildCoveredFamily.finishFamily.derive" && receiver === "operation") {
        // These consts cannot be replaced by an unrelated payload with the
        // same shape or by a valid sibling drawn from the other source.
        const operation = declaredVariable(node.expression, "operation");
        return operation && ts.isPropertyAccessExpression(operation) &&
          sameSyntax(operation, "binding?.nativePayload", file) &&
          sameSyntax(declaredVariable(operation.expression, "binding"), "plan.constraint", file) &&
          sameSyntax(declaredVariable(call.arguments[0], "active"),
            "transition.compose(left.producing, right.producing, left.span.start, left.span.end, right.span.end)", file) &&
          sameSyntax(declaredVariable(call.arguments[1], "left"),
            "leftSource.payloadOwner === operation ? leftSource.payload : operation.native(operandSign(leftSource))", file) &&
          sameSyntax(declaredVariable(call.arguments[2], "right"),
            "rightSource.payloadOwner === operation ? rightSource.payload : operation.native(operandSign(rightSource))", file) &&
          callMatches(call, ["active", "left", "right", "left.span.start", "left.span.end", "right.span.end", "accept"], file);
      }
      if (family === "HpsgNativePayload" && property === "materialize")
        return caller === "constraintForest.payloadSign" && receiver === "owner" && callMatches(call, ["payload"], file);
      if (family === "HpsgCurrentDaughterQuery" && property === "compose")
        return caller === "constraintCurrentQuery.compose" && receiver === "query" &&
          sameSyntax(declaredVariable(node.expression, "query"), "plan.currentQuery", file) &&
          sameSyntax(declaredVariable(call.arguments[0], "producer"), "descriptor(edge.mother!)", file) &&
          callMatches(call, ["producer", "active", "left.active", "right.active", "edge.left.start", "edge.left.end", "edge.right.end"], file);
      if (family === "HpsgCurrentDaughterQuery" && property === "transfer")
        return caller === "constraintCurrentQuery.current" && receiver === "value.row.query" &&
          call.arguments[1] && ts.isPropertyAccessExpression(call.arguments[1]) &&
          sameSyntax(declaredVariable(call.arguments[1].expression, "edge"), "value.arm!.edge", file) &&
          sameSyntax(declaredVariable(call.arguments[2], "left"), "current(value.left!)", file) &&
          sameSyntax(declaredVariable(call.arguments[3], "right"), "current(value.right!)", file) &&
          callMatches(call, ["descriptor(value.row.node)", "edge.active", "left", "right",
            "edge.left.start", "edge.left.end", "edge.right.end"], file);
    }
    // The installing wrapper dispatches to the original Action materializer
    // only after narrowing to its actual original selected source case.
    return path === "hpsg/clause-parser.ts" && family === "HpsgNativePayload" &&
      property === "materialize" && caller === "independentActionBoundPayload.materialize" &&
      receiver === "payload" && callMatches(call, ["source"], file) &&
      ts.isReturnStatement(call.parent) && ts.isIfStatement(call.parent.parent) &&
      call.parent.parent.expression.getText(file) === '"firstAction" in source';
  }
  function payloadPublication(node, file) {
    const call = node.parent;
    if (!ts.isCallExpression(call) || call.expression !== node) return false;
    const caller = enclosing(node);
    if (caller === "constraintForest.operandSign")
      return callMatches(call, ["value.payload", "value.payloadOwner"], file);
    return caller === "constraintForest.buildFamily.buildCoveredFamily.finishFamily.execute.native" &&
      sameSyntax(declaredVariable(call.arguments[1], "operation"), "pendingAccept.producer.plan.constraint?.nativePayload", file) &&
      callMatches(call, ["payload", "operation"], file);
  }
  for (const file of program.getSourceFiles()) {
    const path = relative(sourceRoot, file.fileName);
    if (path.startsWith("..") || file.isDeclarationFile) continue;
    const record = (node, boundary) => {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      routes.push({ boundary, file: path, caller: enclosing(node), line });
    };
    function fail(node, boundary) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      rejected.push(`${path}:${line}: ${boundary} must consume its exact selected native source at the registered publication boundary`);
    }
    function inspect(node) {
      if (path === nativeSourceOwner && ts.isIdentifier(node) && node.text === "payloadSign") {
        const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
        if (declaration && ts.isFunctionDeclaration(declaration) && declaration.name !== node &&
            enclosing(declaration) === "constraintForest") {
          if (payloadPublication(node, file)) record(node, "payloadSign");
          else fail(node, "payloadSign");
        }
      } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const property = propertyName(node);
        const family = propertyOf(node, property);
        if (family) {
          const boundary = family + "." + property;
          if (allowed(node, property, family, file, path)) record(node, boundary);
          else fail(node, boundary);
        }
      } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        const key = node.propertyName ?? node.name;
        const property = ts.isComputedPropertyName(key) ? literal(key.expression) : named(key);
        const parent = node.parent.parent;
        if (property && members.has(property) && ts.isVariableDeclaration(parent) && parent.initializer) {
          const family = owner(memberSymbol(checker.getTypeAtLocation(parent.initializer), property), property);
          if (family) fail(node, family + "." + property);
        }
      } else if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
          ts.isVariableDeclaration(node.parent) && node.parent.initializer === node) {
        const before = checker.getTypeAtLocation(node.expression), after = checker.getTypeAtLocation(node);
        for (const property of members) {
          const family = owner(memberSymbol(before, property), property);
          const replacement = memberSymbol(after, property);
          if (family && replacement && !owner(replacement, property)) fail(node, family + "." + property);
        }
      } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          ((named(node.expression.expression) === "Reflect" && named(node.expression.name) === "get") ||
           (named(node.expression.expression) === "Object" && named(node.expression.name) === "getOwnPropertyDescriptor"))) {
        const [candidate, key] = node.arguments, property = literal(key);
        if (candidate && property && members.has(property)) {
          const family = owner(memberSymbol(checker.getTypeAtLocation(candidate), property), property);
          if (family) fail(node, family + "." + property);
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(file);
  }
  return { routes, violations: rejected };
}

export function nativeOwnershipPublicationViolations(program) {
  return nativeOwnershipPublicationInventory(program).violations;
}
