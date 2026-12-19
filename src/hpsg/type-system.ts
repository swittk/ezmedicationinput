import { equalStructuredValues } from "../stable-structure";

export interface HpsgAppropriateFeature {
  valueType: string;
  required?: boolean;
}

export interface HpsgTypeDefinition {
  name: string;
  parents?: string[];
  features?: Record<string, HpsgAppropriateFeature>;
}

export type HpsgFeatureValue = HpsgFeatureNode | HpsgFeatureAtom;

export interface HpsgFeatureNode {
  kind: "node";
  type: string;
  features: Record<string, HpsgFeatureValue>;
}

export interface HpsgFeatureAtom {
  kind: "atom";
  type: "atom" | "string" | "number" | "boolean" | "json";
  value: unknown;
}

export interface HpsgFeatureValidationIssue {
  path: string;
  message: string;
}

export interface HpsgUnificationResult {
  value?: HpsgFeatureValue;
  issues: HpsgFeatureValidationIssue[];
}

export class HpsgTypeSystem {
  private readonly definitions = new Map<string, HpsgTypeDefinition>();
  private readonly subtypeCache = new Map<string, boolean>();
  private readonly appropriateCache = new Map<string, Record<string, HpsgAppropriateFeature>>();
  private readonly compatibleTypeCache = new Map<string, string | null>();

  constructor(definitions: HpsgTypeDefinition[] = []) {
    for (const definition of definitions) this.addType(definition);
  }

  addType(definition: HpsgTypeDefinition): void {
    if (!definition.name) throw new Error("HPSG type name cannot be empty.");
    this.subtypeCache.clear();
    this.appropriateCache.clear();
    this.compatibleTypeCache.clear();
    this.definitions.set(definition.name, {
      name: definition.name,
      parents: (definition.parents ?? []).slice(),
      features: definition.features ? { ...definition.features } : undefined
    });
  }

  hasType(type: string): boolean {
    return this.definitions.has(type);
  }

  definition(type: string): HpsgTypeDefinition | undefined {
    return this.definitions.get(type);
  }

  isSubtype(actual: string, expected: string): boolean {
    if (actual === expected) return true;
    const cacheKey = `${actual}\u0000${expected}`;
    const cached = this.subtypeCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const visited = new Set<string>();
    const agenda = [actual];
    let result = false;
    while (agenda.length) {
      const current = agenda.pop() as string;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const parent of this.definitions.get(current)?.parents ?? []) {
        if (parent === expected) {
          result = true;
          agenda.length = 0;
          break;
        }
        agenda.push(parent);
      }
    }
    this.subtypeCache.set(cacheKey, result);
    return result;
  }

  mostSpecificCompatibleType(left: string, right: string): string | undefined {
    if (left === right) return left;
    const cacheKey = left <= right ? `${left}\u0000${right}` : `${right}\u0000${left}`;
    const cached = this.compatibleTypeCache.get(cacheKey);
    if (cached !== undefined) return cached ?? undefined;
    if (this.isSubtype(left, right)) { this.compatibleTypeCache.set(cacheKey, left); return left; }
    if (this.isSubtype(right, left)) { this.compatibleTypeCache.set(cacheKey, right); return right; }
    const candidates = Array.from(this.definitions.keys()).filter((candidate) =>
      this.isSubtype(candidate, left) && this.isSubtype(candidate, right)
    );
    if (!candidates.length) { this.compatibleTypeCache.set(cacheKey, null); return undefined; }
    candidates.sort((a, b) => {
      if (this.isSubtype(a, b) && !this.isSubtype(b, a)) return -1;
      if (this.isSubtype(b, a) && !this.isSubtype(a, b)) return 1;
      return a.localeCompare(b);
    });
    const result = candidates[0];
    this.compatibleTypeCache.set(cacheKey, result);
    return result;
  }

  appropriateFeatures(type: string): Record<string, HpsgAppropriateFeature> {
    const cached = this.appropriateCache.get(type);
    if (cached) return cached;
    const result: Record<string, HpsgAppropriateFeature> = {};
    const visited = new Set<string>();
    const apply = (current: string) => {
      if (visited.has(current)) return;
      visited.add(current);
      const definition = this.definitions.get(current);
      for (const parent of definition?.parents ?? []) apply(parent);
      for (const key of Object.keys(definition?.features ?? {})) {
        result[key] = (definition?.features as Record<string, HpsgAppropriateFeature>)[key];
      }
    };
    apply(type);
    this.appropriateCache.set(type, result);
    return result;
  }
}

export function featureNode(type: string, features: Record<string, HpsgFeatureValue> = {}): HpsgFeatureNode {
  return { kind: "node", type, features };
}

export function featureAtom(value: unknown, type?: HpsgFeatureAtom["type"]): HpsgFeatureAtom {
  const inferred = type ?? (
    typeof value === "string" ? "string" :
    typeof value === "number" ? "number" :
    typeof value === "boolean" ? "boolean" :
    "json"
  );
  return { kind: "atom", type: inferred, value };
}


export function validateFeatureStructureShallow(
  value: HpsgFeatureNode,
  typeSystem: HpsgTypeSystem,
  path = "$"
): HpsgFeatureValidationIssue[] {
  const definition = typeSystem.definition(value.type);
  if (!definition) return [{ path, message: `Unknown feature-structure type ${value.type}.` }];
  const appropriate = typeSystem.appropriateFeatures(value.type);
  const issues: HpsgFeatureValidationIssue[] = [];
  for (const feature of Object.keys(value.features)) {
    const spec = appropriate[feature];
    if (!spec) {
      issues.push({ path: `${path}.${feature}`, message: `Feature ${feature} is not appropriate for type ${value.type}.` });
      continue;
    }
    const child = value.features[feature];
    if (!typeSystem.isSubtype(child.type, spec.valueType)) {
      issues.push({ path: `${path}.${feature}`, message: `Feature ${feature} expects ${spec.valueType}, got ${child.type}.` });
    }
  }
  for (const feature of Object.keys(appropriate)) {
    if (appropriate[feature].required && value.features[feature] === undefined) {
      issues.push({ path, message: `Required feature ${feature} is missing from type ${value.type}.` });
    }
  }
  return issues;
}

export function validateFeatureStructure(
  value: HpsgFeatureValue,
  typeSystem: HpsgTypeSystem,
  path = "$",
  visited = new Set<HpsgFeatureNode>()
): HpsgFeatureValidationIssue[] {
  const issues: HpsgFeatureValidationIssue[] = [];
  collectFeatureIssues(value, typeSystem, path, visited, issues);
  return issues;
}

// Accumulate diagnostics in traversal order. A valid child contributes
// nothing, so it need not allocate and spread its own empty issue list.
function collectFeatureIssues(
  value: HpsgFeatureValue,
  typeSystem: HpsgTypeSystem,
  path: string,
  visited: Set<HpsgFeatureNode>,
  issues: HpsgFeatureValidationIssue[]
): void {
  if (value.kind === "atom") {
    if (!typeSystem.hasType(value.type)) issues.push({ path, message: `Unknown atom type ${value.type}.` });
    return;
  }
  if (visited.has(value)) return;
  visited.add(value);
  if (!typeSystem.definition(value.type)) {
    issues.push({ path, message: `Unknown feature-structure type ${value.type}.` });
    return;
  }
  const appropriate = typeSystem.appropriateFeatures(value.type);
  for (const feature in value.features) {
    if (!Object.prototype.hasOwnProperty.call(value.features, feature)) continue;
    const spec = appropriate[feature];
    const childPath = `${path}.${feature}`;
    if (!spec) {
      issues.push({ path: childPath, message: `Feature ${feature} is not appropriate for type ${value.type}.` });
      continue;
    }
    const child = value.features[feature];
    if (!typeSystem.isSubtype(child.type, spec.valueType)) {
      issues.push({ path: childPath, message: `Feature ${feature} expects ${spec.valueType}, got ${child.type}.` });
    }
    collectFeatureIssues(child, typeSystem, childPath, visited, issues);
  }
  for (const feature in appropriate) {
    if (Object.prototype.hasOwnProperty.call(appropriate, feature) &&
        appropriate[feature].required && value.features[feature] === undefined) {
      issues.push({ path, message: `Required feature ${feature} is missing from type ${value.type}.` });
    }
  }
}

export function unifyFeatureStructures(
  left: HpsgFeatureValue,
  right: HpsgFeatureValue,
  typeSystem: HpsgTypeSystem
): HpsgUnificationResult {
  const pairMemo = new Map<HpsgFeatureNode, Map<HpsgFeatureNode, HpsgFeatureNode>>();
  const cloneMemo = new Map<HpsgFeatureNode, HpsgFeatureNode>();
  const issues: HpsgFeatureValidationIssue[] = [];

  const cloneValue = (value: HpsgFeatureValue): HpsgFeatureValue => {
    if (value.kind === "atom") return { ...value };
    const cached = cloneMemo.get(value);
    if (cached) return cached;
    const clone = featureNode(value.type);
    cloneMemo.set(value, clone);
    for (const key of Object.keys(value.features)) clone.features[key] = cloneValue(value.features[key]);
    return clone;
  };

  const unify = (a: HpsgFeatureValue, b: HpsgFeatureValue, path: string): HpsgFeatureValue | undefined => {
    const unifiedType = typeSystem.mostSpecificCompatibleType(a.type, b.type);
    if (!unifiedType) {
      issues.push({ path, message: `Incompatible types ${a.type} and ${b.type}.` });
      return undefined;
    }
    if (a.kind === "atom" || b.kind === "atom") {
      if (a.kind !== "atom" || b.kind !== "atom" || !equalStructuredValues(a.value, b.value)) {
        issues.push({ path, message: "Feature atom values conflict." });
        return undefined;
      }
      return featureAtom(a.value, unifiedType as HpsgFeatureAtom["type"]);
    }
    const byRight = pairMemo.get(a);
    const memoized = byRight?.get(b);
    if (memoized) return memoized;
    const result = featureNode(unifiedType);
    if (byRight) byRight.set(b, result);
    else {
      const row = new Map<HpsgFeatureNode, HpsgFeatureNode>();
      row.set(b, result);
      pairMemo.set(a, row);
    }
    // Visit common and left-only features first, then right-only features.
    // This preserves the union's order without building a Set and three arrays.
    for (const key in a.features) {
      if (!Object.prototype.hasOwnProperty.call(a.features, key)) continue;
      const av = a.features[key];
      const bv = b.features[key];
      if (av && bv) {
        const merged = unify(av, bv, `${path}.${key}`);
        if (!merged) return undefined;
        result.features[key] = merged;
      } else if (av) result.features[key] = cloneValue(av);
      else if (bv) result.features[key] = cloneValue(bv);
    }
    for (const key in b.features) {
      if (!Object.prototype.hasOwnProperty.call(b.features, key) ||
          Object.prototype.hasOwnProperty.call(a.features, key)) continue;
      const bv = b.features[key];
      if (bv) result.features[key] = cloneValue(bv);
    }
    return result;
  };

  const value = unify(left, right, "$HPSG");
  if (!value) return { issues };
  const validation = validateFeatureStructure(value, typeSystem);
  if (validation.length) return { issues: [...issues, ...validation] };
  return { value, issues };
}

/** A structured diagnostic view, with explicit references for reentrant nodes. */
export type CanonicalFeatureView =
  | { atom: string; value: unknown }
  | { ref: number }
  | { id: number; type: string; features: Record<string, CanonicalFeatureView> };

/** Export an inspectable graph, not a serialized string. Consumers that need a
 * wire/log format can encode it at their own I/O boundary.
 * @param value Feature graph to inspect outside the unifier.
 */
export function canonicalFeatureStructure(value: HpsgFeatureValue): CanonicalFeatureView {
  const ids = new Map<HpsgFeatureNode, number>();
  let nextId = 1;
  const encode = (current: HpsgFeatureValue): CanonicalFeatureView => {
    if (current.kind === "atom") return { atom: current.type, value: current.value };
    const existing = ids.get(current);
    if (existing) return { ref: existing };
    const id = nextId++;
    ids.set(current, id);
    const features: Record<string, CanonicalFeatureView> = {};
    for (const key of Object.keys(current.features).sort()) features[key] = encode(current.features[key]);
    return { id, type: current.type, features };
  };
  return encode(value);
}


const SIGN_TYPES = [
  "method-sign", "route-sign", "site-sign", "dose-sign", "schedule-sign",
  "prn-sign", "instruction-sign", "conditional-sign", "clinical-adjunct-sign",
  "guard-predicate-sign", "guard-operator-sign", "guard-marker-sign",
  "adjustment-sign", "connector-sign", "site-relative-marker-sign",
  "site-predicate-sign"
];

export const HPSG_TYPE_SYSTEM = new HpsgTypeSystem([
  { name: "top" },
  { name: "atom", parents: ["top"] },
  { name: "string", parents: ["atom"] },
  { name: "number", parents: ["atom"] },
  { name: "boolean", parents: ["atom"] },
  { name: "json", parents: ["atom"] },
  { name: "sign", parents: ["top"], features: { SYNSEM: { valueType: "synsem", required: true } } },
  { name: "word-sign", parents: ["sign"] },
  {
    name: "phrase-sign",
    parents: ["sign"],
    features: {
      LEFT_DTR: { valueType: "sign" },
      RIGHT_DTR: { valueType: "sign" }
    }
  },
  {
    name: "headed-phrase",
    parents: ["phrase-sign"],
    features: {
      HEAD_DTR: { valueType: "sign", required: true },
      NON_HEAD_DTR: { valueType: "sign", required: true }
    }
  },
  { name: "head-complement-phrase", parents: ["headed-phrase"] },
  { name: "head-adjunct-phrase", parents: ["headed-phrase"] },
  { name: "head-marker-phrase", parents: ["headed-phrase"] },
  { name: "site-relative-clause", parents: ["head-marker-phrase"] },
  { name: "restricted-site-phrase", parents: ["head-adjunct-phrase"] },
  { name: "recurring-course-phrase", parents: ["head-adjunct-phrase"] },
  { name: "procedure-sequence-phrase", parents: ["phrase-sign"] },
  { name: "conditional-instruction-phrase", parents: ["phrase-sign"] },
  { name: "guard-predicate-phrase", parents: ["coordination-phrase"] },
  { name: "guard-coordination-tail", parents: ["head-complement-phrase"] },
  { name: "guard-negation-phrase", parents: ["head-complement-phrase"] },
  { name: "medication-guard-phrase", parents: ["head-marker-phrase"] },
  { name: "coordination-phrase", parents: ["phrase-sign"] },
  { name: "site-coordination-phrase", parents: ["coordination-phrase"] },
  { name: "clause-sign", parents: ["phrase-sign"] },
  { name: "administration-clause", parents: ["clause-sign", "headed-phrase"] },
  ...SIGN_TYPES.map((name) => ({ name, parents: ["word-sign"] })),
  {
    name: "synsem",
    parents: ["top"],
    features: {
      HEAD: { valueType: "head", required: true },
      VALENCE: { valueType: "valence", required: true },
      CONT: { valueType: "content", required: true },
      NONLOC: { valueType: "nonlocal", required: true }
    }
  },
  {
    name: "head",
    parents: ["top"],
    features: {
      METHOD: { valueType: "method-feature" },
      ROUTE: { valueType: "route-feature" },
      DOSE: { valueType: "dose-feature" },
      SCHEDULE: { valueType: "schedule-feature" }
    }
  },
  {
    name: "valence",
    parents: ["top"],
    features: {
      SITE: { valueType: "site-feature" },
      PRN: { valueType: "prn-feature" },
      INSTRUCTIONS: { valueType: "instruction-feature" },
      PATIENT_INSTRUCTION: { valueType: "patient-instruction-feature" }
    }
  },
  {
    name: "content",
    parents: ["top"],
    features: {
      CLAUSE_KIND: { valueType: "string" },
      REGIMEN_ADJUSTMENT: { valueType: "string" },
      CONDITION: { valueType: "condition-feature" },
      CLINICAL_ADJUNCT: { valueType: "clinical-adjunct-feature" },
      GUARD: { valueType: "guard-feature" },
      SCOPED_ADMINISTRATION: { valueType: "scoped-administration-feature" },
      SCOPE_CLOSED: { valueType: "boolean" },
      COORDINATION_MARKER: { valueType: "coordination-marker-feature" },
      SITE_RELATIVE_MARKER: { valueType: "site-relative-marker-feature" },
      SITE_PREDICATE: { valueType: "site-predicate-feature" },
      SITE_RESTRICTION: { valueType: "site-restriction-feature" }
    }
  },
  { name: "method-feature", parents: ["top"] },
  { name: "route-feature", parents: ["top"] },
  { name: "dose-feature", parents: ["top"] },
  { name: "schedule-feature", parents: ["top"] },
  { name: "site-feature", parents: ["top"] },
  { name: "prn-feature", parents: ["top"] },
  { name: "instruction-feature", parents: ["top"] },
  { name: "patient-instruction-feature", parents: ["top"] },
  { name: "condition-feature", parents: ["top"] },
  { name: "clinical-adjunct-feature", parents: ["top"] },
  { name: "guard-feature", parents: ["top"] },
  { name: "scoped-administration-feature", parents: ["top"] },
  { name: "coordination-marker-feature", parents: ["top"] },
  { name: "site-relative-marker-feature", parents: ["top"] },
  { name: "site-predicate-feature", parents: ["top"] },
  { name: "site-restriction-feature", parents: ["top"] },
  {
    name: "nonlocal",
    parents: ["top"],
    features: { SCOPE_REQUIREMENT: { valueType: "scope-requirement-feature" } }
  },
  { name: "scope-requirement-feature", parents: ["top"] }
]);
