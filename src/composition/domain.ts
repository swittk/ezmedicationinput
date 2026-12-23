import { port, type KeyPart, type SemanticKey } from "./kernel";
import type { HpsgSynsem } from "../hpsg/signature";
import type { HpsgUtteranceLink } from "../hpsg/utterance-model";
import type { CanonicalChoice } from "../canonical/course";
import type { TextRange } from "../types";
export interface CompositionMember {
  readonly key: SemanticKey;
  readonly sourceRange: TextRange;
  readonly synsem: HpsgSynsem;
  readonly phase?: number;
  readonly choice?: CanonicalChoice;
}
export interface CompositionProgram {
  readonly key: SemanticKey;
  readonly members: readonly CompositionMember[];
  readonly links: readonly HpsgUtteranceLink[];
}
export interface ControlMarker {
  readonly kind: "and" | "or" | "then" | "boundary";
  readonly sourceRange: TextRange;
  readonly key: SemanticKey;
  readonly terminal?: true;
  readonly listDelimiter?: true;
}
export const memberPort = port<CompositionMember>("clinical.member", member => member.key);
export const programPort = port<CompositionProgram>("clinical.program", program => program.key);
export const markerPort = port<ControlMarker>("clinical.marker", marker => marker.key);
export const keyParts = (key: SemanticKey): readonly KeyPart[] => typeof key === "string" ? [key] : key;

