import type { HpsgUnificationContext } from "./unification-contracts";

const nativeContexts = new WeakSet<object>();

/** Only a context constructed by the parser carries its complete typed
 * dependencies. Its curated language pack is stable for this operation. */
export function nativeUnificationContext<T extends HpsgUnificationContext>(context: T): T {
  nativeContexts.add(context);
  return context;
}

export function isNativeUnificationContext(context: HpsgUnificationContext): boolean {
  return nativeContexts.has(context);
}

/** A registered vocabulary participates in the same deductions as a built-in
 * one. Sharing is local to the operation and must include its typed inputs. */
export const canPlanNativeUnification = isNativeUnificationContext;
