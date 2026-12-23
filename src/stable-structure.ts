/**
 * Compare acyclic parser/FHIR data directly. Object property order is not
 * meaning; omitted optional fields equal explicit undefined. Array order and
 * primitive types remain significant. Shared values are checked within this call.
 * @param left First structured value.
 * @param right Second structured value.
 */
export function equalStructuredValues(left: unknown, right: unknown): boolean {
  return equalStructuredData(left, right);
}

class ValueClass {
  parent: ValueClass = this;
  size = 1;
  fieldsRead = false;
  fields?: Record<string, unknown>;
}

// Equality of plain values permits independent copies and shared nodes.
// Within one comparison, each successful join checks one pair of local
// records. Later paths into the same class need no repeated traversal.
class ValueEquations {
  private readonly nodes = new WeakMap<object, ValueClass>();

  private root(value: object): ValueClass {
    let known = this.nodes.get(value);
    if (!known) this.nodes.set(value, known = new ValueClass());
    let node: ValueClass = known, root: ValueClass = node;
    while (root.parent !== root) root = root.parent;
    while (node.parent !== root) {
      const next: ValueClass = node.parent;
      node.parent = root;
      node = next;
    }
    return root;
  }

  // Optional undefined fields have no semantic positions. Project them
  // after the first visit so repeated equations cannot rescan one sparse
  // record for every independent equal record. Values stay on their
  // actual child objects, and the view expires with this comparison.
  fieldView(value: Record<string, unknown>): Record<string, unknown> | undefined {
    const node = this.nodes.get(value)!;
    if (!node.fieldsRead) { node.fieldsRead = true; return; }
    if (node.fields !== undefined) return node.fields;
    const fields: Record<string, unknown> = Object.create(null);
    for (const key in value) {
      const part = value[key];
      if (part === undefined) continue;
      fields[key] = part;
    }
    return node.fields = fields;
  }

  shared(left: object, right: object): boolean {
    let first = this.root(left), second = this.root(right);
    if (first === second) return true;
    if (first.size < second.size) {
      const prior = first;
      first = second;
      second = prior;
    }
    second.parent = first;
    first.size += second.size;
    return false;
  }
}

function equalStructuredData(left: unknown, right: unknown, equations?: ValueEquations): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (equations?.shared(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      const a = left[index], b = right[index];
      if (a !== b && a !== null && b !== null && typeof a === "object" && typeof b === "object")
        equations ??= new ValueEquations();
      if (!equalStructuredData(a, b, equations)) return false;
    }
    return true;
  }
  const first = equations?.fieldView(left as Record<string, unknown>);
  const second = equations?.fieldView(right as Record<string, unknown>);
  const before = first ?? left as Record<string, unknown>, after = second ?? right as Record<string, unknown>;
  for (const key in before) {
    const a = before[key];
    if (a === undefined) continue;
    if (!Object.prototype.hasOwnProperty.call(after, key)) return false;
    const b = after[key];
    if (a !== b && a !== null && b !== null && typeof a === "object" && typeof b === "object")
      equations ??= new ValueEquations();
    if (!equalStructuredData(a, b, equations)) return false;
  }
  for (const key in after) {
    if (after[key] !== undefined && (!Object.prototype.hasOwnProperty.call(before, key) ||
        before[key] === undefined)) return false;
  }
  return true;
}

/**
 * Copy acyclic plain data while preserving optional properties and primitive
 * types. Each call owns its nested objects, including unfamiliar FHIR fields.
 * This is not a serializer and never invokes an object's toJSON hook.
 * @param value Plain parser/FHIR data to detach from an editable source.
 */
export function cloneStructuredValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(part => cloneStructuredValue(part)) as T;
  if (value === null || typeof value !== "object") return value;
  const copy = { ...value };
  for (const key of Object.keys(copy) as (keyof T)[]) {
    copy[key] = cloneStructuredValue(value[key]);
  }
  return copy;
}

/** Mix a primitive token without allocating an encoded object/string tree.
 * @param text A property name or primitive textual value.
 * @param seed Type-specific hash seed.
 */
function hashText(text: string, seed: number): number {
  let hash = seed;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Order-independent object / order-sensitive array hash for candidate buckets.
 * A hash is NOT semantic equality: every consumer must compare bucket members
 * with equalStructuredValues before packing or dropping a candidate. Optional
 * undefined fields are omitted consistently with that comparator. Without a
 * supplied cache, nested values share a cache for this call only. The array
 * polynomial also lets retained columns compose the same ordered hash.
 * @param value Acyclic structured value whose candidate bucket is needed.
 * @param immutableHashes Optional caller-owned cache for values immutable during its lifetime.
 */
export function hashStructuredValue(value: unknown, immutableHashes?: WeakMap<object, number>): number {
  if (value === null) return 0x42108421;
  switch (typeof value) {
    case "undefined": return 0x12345678;
    case "boolean": return value ? 0x2468ace1 : 0x2468ace0;
    case "number": return hashText(String(value), 0x811c9dc5);
    case "string": return hashText(value, 0x9e3779b9);
    case "object": {
      if (Array.isArray(value)) {
        const len = value.length;
        if (len === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
        const cached = immutableHashes?.get(value);
        if (cached !== undefined) return cached;
        let hash = 0x517cc1b7;
        for (let index = 0; index < len; index++) {
          const item = value[index];
          if (!immutableHashes && item !== null && typeof item === "object")
            immutableHashes = new WeakMap();
          hash = (Math.imul(hash, 0x01000193) + hashStructuredValue(item, immutableHashes)) >>> 0;
        }
        const result = Math.imul(hash ^ len, 0x01000193) >>> 0;
        if (immutableHashes) immutableHashes.set(value, result);
        return result;
      }
      const cached = immutableHashes?.get(value);
      if (cached !== undefined) return cached;
      let hash = 0x6a09e667;
      let count = 0;
      const record = value as Record<string, unknown>;
      for (const key in record) {
        const part = record[key];
        if (part === undefined) continue;
        if (!immutableHashes && part !== null && typeof part === "object")
          immutableHashes = new WeakMap();
        hash = (hash + Math.imul(hashText(key, 0x85ebca6b) ^ hashStructuredValue(part, immutableHashes), 0x01000193)) >>> 0;
        count++;
      }
      const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
      if (immutableHashes) immutableHashes.set(value, result);
      return result;
    }
    // Non-data values are unequal unless they share identity; the mandatory
    // bucket comparison handles them without inventing a serialized meaning.
    default: return 0x7f4a7c15;
  }
}

export function onlyDefinedFields(value: object | undefined, keys: readonly string[]): boolean {
  if (!value) return true;
  for (const key in value)
    if ((value as Record<string, unknown>)[key] !== undefined && keys.indexOf(key) < 0) return false;
  return true;
}
