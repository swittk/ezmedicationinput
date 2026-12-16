import { fileURLToPath } from "node:url";
import { relative, resolve } from "node:path";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = resolve(root, "src");
const registry = resolve(app, "hpsg/native-combination-registry.ts");
const incidence = resolve(app, "hpsg/daughter-role-incidence.ts");
const signature = resolve(app, "hpsg/signature.ts");
const daughterCompiler = resolve(app, "hpsg/daughter-relation.ts");
const trustedDaughterDispatchers = new Set(["compileDaughterPlan", "publishAdmittedChartDaughter", "publishNominatedDaughter", "sameRegisteredDaughterProduction"]);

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

/** Audit actual bound symbols, not spellings. Aliases, destructuring,
 * imports, callback arguments and literal computed properties retain the
 * same raw operation. Only the registry can name the raw pair iterator. */
export function unregisteredNativeCombinationReferences(program) {
  const checker = program.getTypeChecker();
  const rejected = missingScheduledPositionReceipts(program, checker);
  for (const file of program.getSourceFiles()) {
    const name = resolve(file.fileName);
    const local = relative(app, name);
    if (file.isDeclarationFile || local.startsWith("..") || name === registry || name === incidence) continue;
    const namesRaw = file.text.includes("visitDaughterRoleDelta");
    const namesCombine = file.text.includes("combine") || file.text.includes("publishAdmittedChartDaughter") ||
      file.text.includes("publishNominatedDaughter");
    const canExposeModule = file.text.includes("daughter-role-incidence");
    if (!namesRaw && !canExposeModule && !namesCombine) continue;
    function fail(node, message = "use the registered receiverRoleDelta combination strategy instead of the raw iterator") {
      const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
      rejected.push(relative(root, name) + ":" + (line + 1) + ":" + (character + 1) +
        ": " + message);
    }
    const privateModule = specifier => specifier &&
      checker.getSymbolAtLocation(specifier)?.declarations?.some(d => resolve(d.getSourceFile().fileName) === incidence);
    for (const declaration of file.statements) {
      if (ts.isImportDeclaration(declaration) &&
          declaration.importClause?.namedBindings && ts.isNamespaceImport(declaration.importClause.namedBindings) &&
          privateModule(declaration.moduleSpecifier)) fail(declaration.importClause.namedBindings);
      if (ts.isExportDeclaration(declaration) && (!declaration.exportClause ||
          ts.isNamespaceExport(declaration.exportClause)) && privateModule(declaration.moduleSpecifier)) fail(declaration);
    }
    if (!namesRaw && !namesCombine) continue;
    const isRawDaughter = symbol => unalias(symbol, checker)?.declarations?.some(d =>
      resolve(d.getSourceFile().fileName) === signature && ts.isMethodSignature(d) &&
      d.name.getText() === "combine" && ts.isInterfaceDeclaration(d.parent) && d.parent.name.text === "PhraseBody");
    const compilerCapabilities = new Set(["publishAdmittedChartDaughter", "publishNominatedDaughter"]);
    const calledName = value => value === "visitDaughterRoleDelta" || value === "combine" || compilerCapabilities.has(value);
    function trustedDispatch(node) {
      if (name !== daughterCompiler) return false;
      for (let p = node.parent; p; p = p.parent)
        if (ts.isFunctionDeclaration(p)) return trustedDaughterDispatchers.has(p.name?.text);
      return false;
    }
    function inspect(node) {
      let symbol;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          node.arguments[0] && privateModule(node.arguments[0])) fail(node);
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
      if (symbol?.getName() === "visitDaughterRoleDelta" &&
          symbol.declarations?.some(d => resolve(d.getSourceFile().fileName) === incidence)) fail(node);
      const capability = symbol?.getName();
      if (compilerCapabilities.has(capability) && name !== daughterCompiler &&
          symbol.declarations?.some(d => resolve(d.getSourceFile().fileName) === daughterCompiler)) {
        const expected = capability === "publishAdmittedChartDaughter" ? "hpsg/chart.ts" : "hpsg/constructions.ts";
        const caller = capability === "publishAdmittedChartDaughter" ? "deduceRule" : "nominatedGuard";
        // A capability cannot be extracted from its one original dispatcher,
        // then smuggled to another collection or re-exported as a callback.
        const imports = ts.isImportSpecifier(node.parent);
        const call = ts.isCallExpression(node.parent) && node.parent.expression === node;
        let within = false;
        if (call) for (let p = node.parent; p; p = p.parent) {
          if ((ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p)) && p.name?.getText(file) === caller) {
            within = true; break;
          }
        }
        if (local !== expected || !imports && (!call || !within))
          fail(node, "the chart/nominated dispatch capability is only valid at its original registered producer");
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
  return rejected;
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
  const violations = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram());
  for (const line of violations) console.error(line);
  if (violations.length) process.exitCode = 1;
}
