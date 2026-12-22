import { nativeDaughterPorts } from "../../src/hpsg/native-relation-admission";
import type { HpsgDaughterPorts, HpsgRestrictedProduction } from "../../src/hpsg/signature";

/** These fixture producers consume complete signed daughters. They have
 * no certified bare native payload or independent signed-factor source. */
export function signedDaughterPorts(): HpsgDaughterPorts {
  const { left, right, meaning } = nativeDaughterPorts();
  return { left, right, meaning };
}

// Fixture score bounds are literal constants, independent of any source
// member. The original rank producer can certify that exact property.
export const fixedRankFeatures: NonNullable<HpsgRestrictedProduction<unknown>["ranking"]>["memberFeatures"] =
  (_context, _inventory, retain) => {
    const bound = 5;
    retain?.(() => true, { bound, publish() {} });
    return bound;
  };
