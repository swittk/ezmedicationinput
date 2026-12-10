/** Registration owns immutable plain adapter descriptors. Compare callable
 * capabilities without invoking them. A restored native function is native;
 * a new function remains an observable provider even if its name is unchanged. */
export function nativeCallbackFieldsMatch(actual: object, native: object): boolean {
  const left = actual as Record<string, unknown>, right = native as Record<string, unknown>;
  for (const key of Object.keys(right))
    if (typeof right[key] === "function" && left[key] !== right[key]) return false;
  for (const key of Object.keys(left))
    if (typeof left[key] === "function" && left[key] !== right[key]) return false;
  return true;
}
