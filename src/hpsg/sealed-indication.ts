import { equalStructuredValues } from "../stable-structure";
import type { HpsgSign, HpsgSynsem } from "./signature";

/** The settled owner must retain the signed indication and its selected
 * provider request. An unmarked recipient cannot borrow the need. */
export function ownsSealedIndication(need: HpsgSign | undefined, synsem: HpsgSynsem): boolean {
  const expected = need?.synsem.valence;
  const selected = expected?.instructionCondition?.prnReading ?? expected?.prn, actual = synsem.valence.prn;
  return selected ? !!actual?.enabled && selected.reasonText === actual.reasonText &&
    equalStructuredValues(selected.sourceRange, actual.sourceRange) &&
    equalStructuredValues(selected.lookupRequest, actual.lookupRequest) : !actual;
}
