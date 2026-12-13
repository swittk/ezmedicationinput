/** Identify replacements when selecting registered wording or accessing
 * a precomputed built-in vocabulary. This does not govern chart planning. */
export function nativeCallbackFieldsMatch(actual: object, native: object): boolean {
  const left = actual as Record<string, unknown>, right = native as Record<string, unknown>;
  for (const key of Object.keys(right))
    if (typeof right[key] === "function" && left[key] !== right[key]) return false;
  for (const key of Object.keys(left))
    if (typeof left[key] === "function" && left[key] !== right[key]) return false;
  return true;
}

/** Invalidate vocabulary caches shared between operations on registration. */
export let providerRevision = 0;

export function changeProvider(): void { providerRevision++; }
