import type { HpsgUnificationContext } from "./unification-contracts";

const nativeContexts = new WeakSet<object>();

export function isNativeUnificationContext(context: HpsgUnificationContext): boolean {
  return nativeContexts.has(context);
}

/** A registered vocabulary participates in the same deductions as a built-in
 * one. Sharing is local to the operation and must include its typed inputs. */
export const canPlanNativeUnification = isNativeUnificationContext;
