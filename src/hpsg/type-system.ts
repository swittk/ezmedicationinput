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
  private readonly ancestorTypes = new Map<string, ReadonlySet<string>>();
  private readonly appropriateCache = new Map<string, Record<string, HpsgAppropriateFeature>>();
  private readonly requiredCache = new Map<string, readonly string[]>();
  private readonly compatibleTypeCache = new Map<string, string | null>();
  private _revision = 0;

  get revision(): number {
    return this._revision;
  }

  constructor(definitions: HpsgTypeDefinition[] = []) {
    for (const definition of definitions) this.addType(definition);
  }

  addType(definition: HpsgTypeDefinition): void {
    if (!definition.name) throw new Error("HPSG type name cannot be empty.");
    this._revision++;
    this.ancestorTypes.clear();
    this.appropriateCache.clear();
    this.requiredCache.clear();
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
    return actual === expected || this.ancestorsOf(actual).has(expected);
  }

  /** Ordered traversal is not part of the ancestry contract. */
  ancestorsOf(actual: string): ReadonlySet<string> {
    let ancestors = this.ancestorTypes.get(actual);
    if (!ancestors) {
      // A grammar revision fixes its parent relation. Compile the complete
      // ancestry once, without allocating a pair key on every type query.
      const parents = new Set<string>();
      const agenda = [actual];
      while (agenda.length) {
        const current = agenda.pop()!;
        for (const parent of this.definitions.get(current)?.parents ?? []) {
          if (parents.has(parent)) continue;
          parents.add(parent);
          agenda.push(parent);
        }
      }
      this.ancestorTypes.set(actual, parents);
      ancestors = parents;
    }
    return ancestors;
  }

  mostSpecificCompatibleType(left: string, right: string): string | undefined {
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

  requiredFeatures(type: string): readonly string[] {
    const cached = this.requiredCache.get(type);
    if (cached) return cached;
    const appropriate = this.appropriateFeatures(type);
    const required: string[] = [];
    for (const key in appropriate) {
      if (appropriate[key].required) required.push(key);
    }
    this.requiredCache.set(type, required);
    return required;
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


export function isValidFeatureStructureShallow(
  value: HpsgFeatureNode,
  typeSystem: HpsgTypeSystem
): boolean {
  if (!typeSystem.hasType(value.type)) return false;
  const appropriate = typeSystem.appropriateFeatures(value.type);
  const features = value.features;
  for (const feature in features) {
    const spec = appropriate[feature];
    if (!spec) return false;
    if (!typeSystem.isSubtype(features[feature].type, spec.valueType)) return false;
  }
  const required = typeSystem.requiredFeatures(value.type);
  for (let i = 0; i < required.length; i++) {
    if (features[required[i]] === undefined) return false;
  }
  return true;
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
  if (value.kind === "atom") {
    return typeSystem.hasType(value.type)
      ? []
      : [{ path, message: `Unknown atom type ${value.type}.` }];
  }
  if (visited.has(value)) return [];
  visited.add(value);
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
    issues.push(...validateFeatureStructure(child, typeSystem, `${path}.${feature}`, visited));
  }
  for (const feature of Object.keys(appropriate)) {
    if (appropriate[feature].required && value.features[feature] === undefined) {
      issues.push({ path, message: `Required feature ${feature} is missing from type ${value.type}.` });
    }
  }
  return issues;
}

export function unifyFeatureStructures(
  left: HpsgFeatureValue,
  right: HpsgFeatureValue,
  typeSystem: HpsgTypeSystem
): HpsgUnificationResult {
  interface Binding {
    parent?: Binding;
    size: number;
    type: string;
    atom?: HpsgFeatureAtom;
    features: Record<string, HpsgFeatureValue>;
  }
  const bindings = new Map<HpsgFeatureValue, Binding>();
  const issues: HpsgFeatureValidationIssue[] = [];
  const pending: { left: HpsgFeatureValue; right: HpsgFeatureValue; path: string }[] = [
    { left, right, path: "$HPSG" }
  ];
  function binding(node: HpsgFeatureValue): Binding {
    let item = bindings.get(node);
    if (!item) {
      item = node.kind === "atom"
        ? { size: 1, type: node.type, atom: node, features: {} }
        : { size: 1, type: node.type, features: { ...node.features } };
      bindings.set(node, item);
    }
    let root: Binding = item;
    while (root.parent) root = root.parent;
    let cursor: Binding = item;
    while (cursor.parent && cursor.parent !== root) {
      const parent: Binding = cursor.parent;
      cursor.parent = root;
      cursor = parent;
    }
    return root;
  }
  // Unification identifies nodes, not pairs of paths through the input.
  // Close every equality before encoding result nodes so that a later
  // constraint on another path still applies to the already shared value.
  while (pending.length) {
    const { left: a, right: b, path } = pending.pop()!;
    let aRoot = binding(a), bRoot = binding(b);
    if (aRoot === bRoot) continue;
    const type = typeSystem.mostSpecificCompatibleType(aRoot.type, bRoot.type);
    if (!type) return { issues: [{ path, message: `Incompatible types ${aRoot.type} and ${bRoot.type}.` }] };
    if ((aRoot.atom || bRoot.atom) && (!aRoot.atom || !bRoot.atom ||
        !equalStructuredValues(aRoot.atom.value, bRoot.atom.value)))
      return { issues: [{ path, message: "Feature atom values conflict." }] };
    if (aRoot.size < bRoot.size) {
      const swap = aRoot;
      aRoot = bRoot;
      bRoot = swap;
    }
    bRoot.parent = aRoot;
    aRoot.size += bRoot.size;
    aRoot.type = type;
    for (const feature of Object.keys(bRoot.features)) {
      const first = aRoot.features[feature], second = bRoot.features[feature];
      if (first) pending.push({ left: first, right: second, path: `${path}.${feature}` });
      else aRoot.features[feature] = second;
    }
  }
  const materialized = new Map<Binding, HpsgFeatureValue>();
  const output: { key: Binding; node: HpsgFeatureNode }[] = [];
  const project = (input: HpsgFeatureValue): HpsgFeatureValue => {
    const key = binding(input);
    const prior = materialized.get(key);
    if (prior) return prior;
    if (key.atom) {
      const atom = featureAtom(key.atom.value, key.type as HpsgFeatureAtom["type"]);
      materialized.set(key, atom);
      return atom;
    }
    const node = featureNode(key.type);
    materialized.set(key, node);
    output.push({ key, node });
    return node;
  };
  const value = project(left);
  for (let index = 0; index < output.length; index++) {
    const { key, node } = output[index];
    for (const feature of Object.keys(key.features)) node.features[feature] = project(key.features[feature]);
  }
  const validation = validateFeatureStructure(value, typeSystem);
  if (validation.length) return { issues: [...issues, ...validation] };
  return { value, issues };
}

/** A structured diagnostic view, with explicit references for reentrant nodes. */
/** Same typed values and the same reentrancies, without observing internal
 * node identities or serializing the graph. */
export function equalFeatureGraphs(a: HpsgFeatureValue | undefined, b: HpsgFeatureValue | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const forward = new Map<HpsgFeatureValue, HpsgFeatureValue>();
  const reverse = new Map<HpsgFeatureValue, HpsgFeatureValue>();
  const pending: [HpsgFeatureValue, HpsgFeatureValue][] = [[a, b]];
  while (pending.length) {
    const [left, right] = pending.pop()!;
    if (left.type !== right.type || left.kind !== right.kind) return false;
    const matched = forward.get(left);
    if (matched) {
      if (matched !== right) return false;
      continue;
    }
    if (reverse.has(right)) return false;
    forward.set(left, right);
    reverse.set(right, left);
    if (left.kind === "atom" || right.kind === "atom") {
      if (left.kind !== "atom" || right.kind !== "atom" || !equalStructuredValues(left.value, right.value)) return false;
      continue;
    }
    const keys = Object.keys(left.features);
    if (keys.length !== Object.keys(right.features).length) return false;
    for (const key of keys) {
      const next = right.features[key];
      if (!next || !Object.prototype.hasOwnProperty.call(right.features, key)) return false;
      pending.push([left.features[key], next]);
    }
  }
  return true;
}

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
  "event-nominal-sign", "event-modifier-sign", "event-head-sign", "event-measure-sign", "event-coordinator-sign",
  "method-sign", "route-sign", "site-sign", "dose-sign", "schedule-sign",
  "prn-sign", "procedure-duration-sign", "instruction-sign", "conditional-sign", "clinical-adjunct-sign",
  "guard-predicate-sign", "guard-operator-sign", "guard-marker-sign",
  "adjustment-sign", "choice-header-sign", "connector-sign", "site-relative-marker-sign",
  "site-predicate-sign"
];

const NATIVE_HPSG_TYPES: HpsgTypeDefinition[] = [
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
  { name: "event-nominal-phrase", parents: ["head-adjunct-phrase"] },
  { name: "event-head-phrase", parents: ["head-complement-phrase"] },
  { name: "event-complement-phrase", parents: ["head-complement-phrase"] },
  { name: "event-coordination-tail", parents: ["head-complement-phrase"] },
  { name: "event-coordination-phrase", parents: ["coordination-phrase"] },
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
  { name: "utterance-adjunct-phrase", parents: ["head-marker-phrase"] },
  { name: "utterance-phrase", parents: ["phrase-sign"] },
  { name: "utterance-coordination-tail", parents: ["phrase-sign"] },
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
      TEMPORAL: { valueType: "temporal-valence-feature" },
      NOMINAL: { valueType: "action-argument-feature" },
      ACTIONS: { valueType: "action-valence-feature" },
      AMOUNTS: { valueType: "selected-amount-list" },
      INSTRUCTION_CONDITION: { valueType: "instruction-condition-daughter-feature" },
      CONDITION_ANTECEDENTS: { valueType: "instruction-condition-antecedent-list" },
      INSTRUCTION_WITHHOLDING: { valueType: "instruction-withholding-list" },
      INSTRUCTION_COMPLEMENTS: { valueType: "instruction-complement-list" },
      INSTRUCTION_ELLIPSIS: { valueType: "instruction-site-ellipsis-feature" },
      INSTRUCTIONS: { valueType: "instruction-feature" },
      PATIENT_INSTRUCTION: { valueType: "patient-instruction-feature" }
    }
  },
  {
    name: "content",
    parents: ["top"],
    features: {
      UTTERANCE: { valueType: "utterance-feature" },
      EVENT_SYNTAX: { valueType: "event-syntax-feature" },
      EVENTS: { valueType: "event-selection-list" },
      INSTRUCTION_RELATIONS: { valueType: "instruction-relation-list" },
      ADMINISTRATION_TECHNIQUE: { valueType: "administration-technique-feature" },
      INSTRUCTION_LINKERS: { valueType: "instruction-relation-list" },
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
  { name: "meal-pattern-feature", parents: ["top"], features: {
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    SLOTS: { valueType: "meal-pattern-slot-list", required: true }, RELATION: { valueType: "string" }
  } },
  { name: "meal-pattern-slot-list", parents: ["top"] },
  { name: "meal-pattern-slot-list-end", parents: ["meal-pattern-slot-list"] },
  { name: "meal-pattern-slot-list-cell", parents: ["meal-pattern-slot-list"], features: {
    FIRST: { valueType: "meal-pattern-slot-feature", required: true },
    REST: { valueType: "meal-pattern-slot-list", required: true }
  } },
  { name: "meal-pattern-slot-feature", parents: ["top"], features: {
    VALUE: { valueType: "number", required: true }, EVENT: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true }
  } },
  { name: "utterance-feature", parents: ["top"], features: {
    MEAL_PATTERN: { valueType: "meal-pattern-feature" },
    KIND: { valueType: "string" },
    MEMBERS: { valueType: "utterance-member-list", required: true },
    LINKS: { valueType: "utterance-link-list", required: true },
    ADJUNCTS: { valueType: "utterance-adjunct-list" },
    PENDING: { valueType: "utterance-link-feature" }
  } },
  { name: "utterance-adjunct-list", parents: ["top"] },
  { name: "utterance-adjunct-list-end", parents: ["utterance-adjunct-list"] },
  { name: "utterance-adjunct-list-cell", parents: ["utterance-adjunct-list"], features: {
    FIRST: { valueType: "utterance-adjunct-feature", required: true },
    REST: { valueType: "utterance-adjunct-list", required: true }
  } },
  { name: "utterance-adjunct-feature", parents: ["top"], features: {
    SYNSEM: { valueType: "synsem", required: true }, FROM: { valueType: "number", required: true },
    TO: { valueType: "number", required: true }, SOURCE_START: { valueType: "number", required: true },
    SOURCE_END: { valueType: "number", required: true }, ALTERNATIVE_GROUP: { valueType: "string" },
    BOUNDARY_PENDING: { valueType: "boolean" }
  } },
  { name: "utterance-member-list", parents: ["top"] },
  { name: "utterance-member-list-end", parents: ["utterance-member-list"] },
  { name: "utterance-member-list-cell", parents: ["utterance-member-list"], features: {
    FIRST: { valueType: "utterance-member-feature", required: true },
    REST: { valueType: "utterance-member-list", required: true }
  } },
  { name: "utterance-member-feature", parents: ["top"], features: {
    SYNSEM: { valueType: "synsem", required: true }, PHASE: { valueType: "number", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    CHOICE: { valueType: "utterance-choice-feature" }, AUTHORED: { valueType: "boolean" },
    ADMINISTRATION_GROUP: { valueType: "string" }, ALLOWANCE: { valueType: "utterance-allowance-feature" },
    DAUGHTERS: { valueType: "utterance-member-list" }, DAUGHTER_LINKS: { valueType: "utterance-link-list" }
  } },
  { name: "utterance-allowance-feature", parents: ["top"], features: {
    GROUP: { valueType: "string", required: true }, COUNT: { valueType: "number" },
    COUNT_MAX: { valueType: "number" }, SAME_ADMINISTRATION: { valueType: "boolean" }
  } },
  { name: "utterance-choice-feature", parents: ["top"], features: {
    GROUP: { valueType: "string", required: true }, BRANCH: { valueType: "string", required: true },
    NESTED: { valueType: "utterance-choice-feature" }
  } },
  { name: "utterance-link-list", parents: ["top"] },
  { name: "utterance-link-list-end", parents: ["utterance-link-list"] },
  { name: "utterance-link-list-cell", parents: ["utterance-link-list"], features: {
    FIRST: { valueType: "utterance-link-feature", required: true },
    REST: { valueType: "utterance-link-list", required: true }
  } },
  { name: "utterance-link-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true }, FROM: { valueType: "number" }, TO: { valueType: "number" },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    PHASE_BOUNDARY: { valueType: "boolean" }, IMPLICIT: { valueType: "boolean" },
    CONDITION: { valueType: "instruction-condition-daughter-feature" }, CADENCE_DONOR: { valueType: "number" },
    PRN_AMOUNT_ELLIPSIS: { valueType: "boolean" },
    REPEATED_ADMINISTRATION: { valueType: "selected-action-feature" },
    RECIPIENT_DOMAIN: { valueType: "recipient-domain-feature" }
  } },
  { name: "recipient-domain-feature", parents: ["top"], features: {
    OWNER: { valueType: "selected-action-feature", required: true },
    NOMINAL: { valueType: "action-argument-feature", required: true },
    LEFT_AMOUNT: { valueType: "dose-feature", required: true },
    RIGHT_AMOUNT: { valueType: "dose-feature", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    LEFT_START: { valueType: "number", required: true }, LEFT_END: { valueType: "number", required: true },
    RIGHT_START: { valueType: "number", required: true }, RIGHT_END: { valueType: "number", required: true }
  } },
  { name: "method-feature", parents: ["top"], features: {
    OWNER: { valueType: "selected-action-feature" },
    PROCEDURE_HEAD: { valueType: "boolean" },
    HEAD_CLASS: { valueType: "string" }
  } },
  { name: "route-feature", parents: ["top"] },
  { name: "dose-feature", parents: ["top"], features: {
    ALLOCATION: { valueType: "string" },
    OCCURRENCE_MAXIMUM: { valueType: "boolean" },
    OWNER: { valueType: "selected-action-feature" },
    ARGUMENT: { valueType: "action-argument-feature" },
    NOMINAL: { valueType: "action-argument-feature" }
  } },
  { name: "selected-amount-list", parents: ["top"] },
  { name: "selected-amount-list-end", parents: ["selected-amount-list"] },
  { name: "selected-amount-list-cell", parents: ["selected-amount-list"], features: {
    FIRST: { valueType: "selected-amount-feature", required: true },
    REST: { valueType: "selected-amount-list", required: true }
  } },
  { name: "selected-amount-feature", parents: ["top"], features: {
    DOSE: { valueType: "dose-feature", required: true }, METHOD_CODE: { valueType: "string" },
    HEAD_START: { valueType: "number" }, HEAD_END: { valueType: "number" }
  } },
  { name: "schedule-feature", parents: ["top"] },
  { name: "site-feature", parents: ["top"], features: {
    OWNER: { valueType: "selected-action-feature" },
    ADMINISTRATION_OWNER: { valueType: "selected-action-feature" },
    PREPARATION_HEADS: { valueType: "action-valence-feature" },
    TREATMENT_LOCUS: { valueType: "boolean" },
    DISTRIBUTIVE: { valueType: "boolean" },
    LOCATION_ONLY: { valueType: "boolean" },
    DESTINATION: { valueType: "action-argument-feature" },
    LATERAL_COMPLEMENT: { valueType: "string" },
    LATERAL_COMPLEMENT_REQUIRED: { valueType: "boolean" },
    NOMINAL_START: { valueType: "number" }, NOMINAL_END: { valueType: "number" }
  } },
  { name: "prn-feature", parents: ["top"] },
  { name: "temporal-valence-feature", parents: ["top"], features: {
    DAILY_FREQUENCY_DEFAULT: { valueType: "boolean" },
    SINGLE_DAY_DEFAULT: { valueType: "string" },
    PHASE_ORIGINS: { valueType: "temporal-source-list" },
    WEEKLY_SELECTOR_FREQUENCY: { valueType: "boolean" },
    INDEPENDENT_CADENCE: { valueType: "boolean" },
    CONSTRAINTS: { valueType: "temporal-source-list" },
    CLOCKS: { valueType: "clock-daughter-list" },
    EVENTS: { valueType: "temporal-source-list" },
    COUNT_CADENCES: { valueType: "temporal-source-list" },
    COORDINATIONS: { valueType: "temporal-source-list" }
  } },
  { name: "temporal-source-list", parents: ["top"] },
  { name: "temporal-source-list-end", parents: ["temporal-source-list"] },
  { name: "temporal-source-list-cell", parents: ["temporal-source-list"], features: {
    FIRST: { valueType: "temporal-source-feature", required: true },
    REST: { valueType: "temporal-source-list", required: true }
  } },
  { name: "temporal-source-feature", parents: ["top"], features: {
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    VALUE: { valueType: "json", required: true }, OWNER: { valueType: "selected-action-feature" },
    LEXICAL_ARGUMENT: { valueType: "action-argument-feature" },
    SCOPE: { valueType: "string" }
  } },
  { name: "clock-daughter-list", parents: ["top"] },
  { name: "clock-daughter-list-end", parents: ["clock-daughter-list"] },
  { name: "clock-daughter-list-cell", parents: ["clock-daughter-list"], features: {
    FIRST: { valueType: "clock-daughter-feature", required: true },
    REST: { valueType: "clock-daughter-list", required: true }
  } },
  { name: "clock-daughter-feature", parents: ["top"], features: {
    VALUES: { valueType: "json", required: true },
    RELATION: { valueType: "string" },
    SOURCE_START: { valueType: "number", required: true },
    SOURCE_END: { valueType: "number", required: true },
    OWNER: { valueType: "selected-action-feature" },
    SCOPE: { valueType: "string" }
  } },
  { name: "action-valence-feature", parents: ["top"], features: { MEMBERS: { valueType: "action-list", required: true } } },
  { name: "instruction-complement-list", parents: ["top"] },
  { name: "instruction-complement-list-end", parents: ["instruction-complement-list"] },
  { name: "instruction-complement-list-cell", parents: ["instruction-complement-list"], features: {
    FIRST: { valueType: "instruction-complement-feature", required: true },
    REST: { valueType: "instruction-complement-list", required: true }
  } },
  { name: "instruction-complement-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    OWNER: { valueType: "selected-action-feature" }, ADMINISTRATION: { valueType: "selected-action-feature" },
    ARGUMENT: { valueType: "action-argument-feature" }, CONDITION: { valueType: "json" }, RELATION: { valueType: "string" },
    EXPLICIT: { valueType: "boolean" }, DEPENDENT: { valueType: "boolean" }, FORM: { valueType: "string" },
    SAFETY_SCOPE_TARGET: { valueType: "boolean" },
    IMPLICIT: { valueType: "boolean" }, POLARITY: { valueType: "string" }, CLOSED: { valueType: "boolean" },
    INSTRUCTION: { valueType: "json" },
    DURATION: { valueType: "action-argument-feature" },
    DIRECT_OBJECT_ROLE: { valueType: "string" }, DIRECT_OBJECT_CATEGORY: { valueType: "string" },
    COMPLEMENT_START: { valueType: "number" }, COMPLEMENT_END: { valueType: "number" },
    LEFT_ARGUMENT: { valueType: "action-argument-feature" }, RIGHT_ARGUMENT: { valueType: "action-argument-feature" },
    COORDINATE: { valueType: "selected-action-feature" }, COORDINATION: { valueType: "string" }
  } },
  { name: "instruction-site-ellipsis-feature", parents: ["top"], features: {
    GOVERNOR: { valueType: "selected-action-feature", required: true },
    ARGUMENT: { valueType: "action-argument-feature", required: true },
    POLARITY: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true }
  } },
  { name: "instruction-relation-endpoint", parents: ["top"], features: {
    KIND: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    ACTION: { valueType: "selected-action-feature" }
  } },
  { name: "instruction-relation-marker-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    IMPLICIT: { valueType: "boolean" }
  } },
  { name: "instruction-relation-feature", parents: ["instruction-relation-marker-feature"], features: {
    FROM: { valueType: "instruction-relation-endpoint", required: true },
    TO: { valueType: "instruction-relation-endpoint", required: true }
  } },
  { name: "administration-technique-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true },
    HEAD: { valueType: "selected-action-feature", required: true },
    COMPLEMENT: { valueType: "selected-action-feature", required: true },
    CONTINUATION: { valueType: "selected-action-feature" }
  } },
  { name: "instruction-relation-list", parents: ["top"] },
  { name: "instruction-relation-list-end", parents: ["instruction-relation-list"] },
  { name: "instruction-relation-list-cell", parents: ["instruction-relation-list"], features: {
    FIRST: { valueType: "instruction-relation-marker-feature", required: true },
    REST: { valueType: "instruction-relation-list", required: true }
  } },
  { name: "action-list", parents: ["top"] },
  { name: "action-list-end", parents: ["action-list"] },
  { name: "action-list-cell", parents: ["action-list"], features: {
    FIRST: { valueType: "selected-action-feature", required: true }, REST: { valueType: "action-list", required: true }
  } },
  { name: "selected-action-feature", parents: ["top"], features: {
    PREDICATE: { valueType: "string", required: true }, FORCE: { valueType: "string", required: true },
    POLARITY: { valueType: "string" }, MODALITY: { valueType: "string" }, RELATION: { valueType: "string" },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    ARGUMENTS: { valueType: "action-argument-list", required: true }
  } },
  { name: "action-argument-list", parents: ["top"] },
  { name: "action-argument-list-end", parents: ["action-argument-list"] },
  { name: "action-argument-list-cell", parents: ["action-argument-list"], features: {
    FIRST: { valueType: "action-argument-feature", required: true },
    REST: { valueType: "action-argument-list", required: true }
  } },
  { name: "action-argument-feature", parents: ["top"], features: {
    ROLE: { valueType: "string", required: true }, RELATION: { valueType: "string" },
    RELATION_ALTERNATIVES: { valueType: "json" },
    CLOCK_ALTERNATIVES: { valueType: "json" },
    CONCEPT: { valueType: "string" }, SITE_REFERENCE: { valueType: "boolean" }, VALUE: { valueType: "string", required: true },
    QUANTITY: { valueType: "json" }, CODING: { valueType: "json" }
  } },
  { name: "event-syntax-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true }, REQUIRES: { valueType: "string" },
    NOMINAL: { valueType: "event-nominal-feature" }, HEADS: { valueType: "event-head-list" },
    QUANTITY: { valueType: "event-quantity-feature" }, COORDINATION: { valueType: "string" },
    MODIFIER: { valueType: "string" }, ARTICLE: { valueType: "boolean" },
    CONNECTOR: { valueType: "string" }, DAUGHTER: { valueType: "event-syntax-feature" },
    POSITION_BOUNDARY: { valueType: "boolean" },
    SELECTION: { valueType: "event-selection-feature" }
  } },
  { name: "event-nominal-feature", parents: ["top"], features: {
    KIND: { valueType: "string", required: true }, START: { valueType: "number", required: true },
    END: { valueType: "number", required: true }, EVENT: { valueType: "string" }, ACTIVITY: { valueType: "json" },
    EVENT_PHASE: { valueType: "string" },
    MODIFIED_MEAL_STATE: { valueType: "boolean" },
    QUALIFIED_EVENT_HEAD: { valueType: "boolean" },
    LEXICAL_POSITION: { valueType: "boolean" },
    ADJUNCTS: { valueType: "event-head-list" }, LOCATIONS: { valueType: "json" },
    ACTION: { valueType: "selected-action-feature" }, ACTION_SYNSEM: { valueType: "synsem" },
    ADMINISTRATION_RANGE: { valueType: "json" },
    SITE_VALENCE: { valueType: "string" },
    ROLE: { valueType: "string" }, CONCEPT: { valueType: "string" }, VALUE: { valueType: "string" }
  } },
  { name: "event-quantity-feature", parents: ["top"], features: {
    VALUE: { valueType: "number", required: true }, UNIT: { valueType: "string", required: true },
    BOUND: { valueType: "string" }, COMPARATOR: { valueType: "string" },
    MINUTES: { valueType: "number" }, RANGED: { valueType: "boolean" }
  } },
  { name: "event-head-feature", parents: ["top"], features: {
      IMMEDIATE_START: { valueType: "number" }, IMMEDIATE_END: { valueType: "number" },
    START: { valueType: "number", required: true }, END: { valueType: "number", required: true },
    RELATION: { valueType: "string" }, NOMINAL_RELATION: { valueType: "string" }, ARGUMENT_RELATION: { valueType: "string" },
    BARE: { valueType: "boolean" }, RECURRING: { valueType: "boolean" }, UNRESOLVED: { valueType: "boolean" },
    CALENDAR_COMPLEMENT: { valueType: "boolean" },
    QUANTITY: { valueType: "event-quantity-feature" },
    NOMINAL: { valueType: "event-nominal-feature" }, EVENT: { valueType: "string" }, CONNECTOR: { valueType: "string" },
    POSITION_BOUNDARY: { valueType: "boolean" }
  } },
  { name: "event-head-list", parents: ["top"] },
  { name: "event-head-list-end", parents: ["event-head-list"] },
  { name: "event-head-list-cell", parents: ["event-head-list"], features: {
    FIRST: { valueType: "event-head-feature", required: true }, REST: { valueType: "event-head-list", required: true }
  } },
  { name: "event-selection-feature", parents: ["top"], features: {
    TIMING: { valueType: "json" }, LOCAL_ARGUMENTS: { valueType: "action-argument-list" },
    OWNER: { valueType: "selected-action-feature" },
    CONDITION_START: { valueType: "number" }, CONDITION_END: { valueType: "number" },
    KIND: { valueType: "string", required: true }, SOURCE_START: { valueType: "number", required: true },
    SOURCE_END: { valueType: "number", required: true }, SOURCE_TEXT: { valueType: "string", required: true },
    DAUGHTERS: { valueType: "event-head-list", required: true },
    IMMEDIATE_BASE: { valueType: "event-selection-feature" },
    COORDINATION: { valueType: "string" }, REPRESENTATION: { valueType: "string" },
    ADMINISTRATION_START: { valueType: "number" }, ADMINISTRATION_END: { valueType: "number" },
    INHERITED_ADMINISTRATION: { valueType: "boolean" },
    INITIAL_ACTIVITY: { valueType: "boolean" },
    REFINES_START: { valueType: "number" }, REFINES_END: { valueType: "number" }
  } },
  { name: "event-selection-list", parents: ["top"] },
  { name: "event-selection-list-end", parents: ["event-selection-list"] },
  { name: "event-selection-list-cell", parents: ["event-selection-list"], features: {
    FIRST: { valueType: "event-selection-feature", required: true },
    REST: { valueType: "event-selection-list", required: true }
  } },
  { name: "instruction-feature", parents: ["top"] },
  { name: "patient-instruction-feature", parents: ["top"] },
  { name: "instruction-condition-daughter-feature", parents: ["top"], features: {
    RELATION: { valueType: "string", required: true },
    SOURCE_START: { valueType: "number", required: true }, SOURCE_END: { valueType: "number", required: true },
    PREDICATE: { valueType: "json" }, TIMING: { valueType: "action-argument-feature" },
    CLINICAL: { valueType: "json" }, CALENDAR: { valueType: "json" },
    CLINICAL_GUARD: { valueType: "boolean" }, PRN_READING: { valueType: "json" },
    SYMPTOM_ONSET: { valueType: "boolean" },
    ALTERNATIVE: { valueType: "boolean" }, ANTECEDENT: { valueType: "instruction-condition-daughter-feature" },
    TARGET_START: { valueType: "number" }, TARGET_END: { valueType: "number" }, ACTIONS: { valueType: "action-valence-feature" }
  } },
  { name: "instruction-condition-antecedent-list", parents: ["top"] },
  { name: "instruction-condition-antecedent-list-end", parents: ["instruction-condition-antecedent-list"] },
  { name: "instruction-condition-antecedent-list-cell", parents: ["instruction-condition-antecedent-list"], features: {
    FIRST: { valueType: "instruction-condition-daughter-feature", required: true },
    REST: { valueType: "instruction-condition-antecedent-list", required: true }
  } },
  { name: "instruction-withholding-list", parents: ["top"] },
  { name: "instruction-withholding-list-end", parents: ["instruction-withholding-list"] },
  { name: "instruction-withholding-list-cell", parents: ["instruction-withholding-list"], features: {
    FIRST: { valueType: "instruction-withholding-daughter-feature", required: true },
    REST: { valueType: "instruction-withholding-list", required: true }
  } },
  { name: "instruction-withholding-daughter-feature", parents: ["top"], features: {
    OWNER: { valueType: "selected-action-feature", required: true }, TARGET: { valueType: "json", required: true },
    NEGATIVE_REQUIRED: { valueType: "boolean" }, TARGET_SOURCE: { valueType: "json" },
    TARGET_COMPLETE: { valueType: "boolean" }, CALENDAR_ADVICE_ONLY: { valueType: "boolean" },
    ADVICE_ONLY: { valueType: "boolean" }
  } },
  { name: "condition-feature", parents: ["top"], features: {
    PREDICATE_DAUGHTER: { valueType: "instruction-condition-daughter-feature" }
  } },
  { name: "clinical-adjunct-feature", parents: ["top"] },
  { name: "guard-feature", parents: ["top"], features: {
    NOMINAL_COMPLEMENTS: { valueType: "guard-nominal-list" }
  } },
  { name: "guard-nominal-list", parents: ["top"] },
  { name: "guard-nominal-list-end", parents: ["guard-nominal-list"] },
  { name: "guard-nominal-list-cell", parents: ["guard-nominal-list"], features: {
    FIRST: { valueType: "guard-nominal-complement-feature", required: true },
    REST: { valueType: "guard-nominal-list", required: true }
  } },
  { name: "guard-nominal-complement-feature", parents: ["top"], features: {
    CATEGORY: { valueType: "string", required: true }, HEAD: { valueType: "json", required: true },
    AMOUNT: { valueType: "json", required: true }, MARKER: { valueType: "json", required: true }
  } },
  { name: "scoped-administration-feature", parents: ["top"], features: {
    PREDICATE_DAUGHTERS: { valueType: "instruction-condition-antecedent-list" }
  } },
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
];

export const HPSG_TYPE_SYSTEM = new HpsgTypeSystem(NATIVE_HPSG_TYPES);
const nativeDefinitions = new Map<string, HpsgTypeDefinition>();
for (const type of NATIVE_HPSG_TYPES) nativeDefinitions.set(type.name, HPSG_TYPE_SYSTEM.definition(type.name)!);
let nativeRevision = HPSG_TYPE_SYSTEM.revision, nativeTypesUnchanged = true;

/** A built-in producer cannot introduce this nominal type. A rule
 * requiring it cannot be the first extension rule to derive a sign. */
export function requiresExtensionType(type: string | undefined): boolean {
  if (!type || nativeDefinitions.has(type)) return false;
  const revision = HPSG_TYPE_SYSTEM.revision;
  if (revision !== nativeRevision) {
    nativeRevision = revision;
    nativeTypesUnchanged = true;
    for (const [name, definition] of nativeDefinitions) {
      if (HPSG_TYPE_SYSTEM.definition(name) !== definition) { nativeTypesUnchanged = false; break; }
    }
  }
  return nativeTypesUnchanged;
}
