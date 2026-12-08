import type {
  HpsgInstructionRelation, HpsgInstructionRelationMarker, HpsgSynsem
} from "./signature";

/** A native construction's two relation fields before parent materialization.
 *
 * Slots are in the exact final order. A missing slot is filtered from that
 * field; an empty field means undefined, never an empty list. Every returned
 * value is an actual immutable semantic record, including its Action/Event
 * identities. Reading a slot must not allocate, mutate or reconstruct it.
 *
 * The chart may compare this view with an admitted meaning. It must compare
 * all other SYNSEM fields normally and cannot treat the unprojected relation
 * fields on that SYNSEM as the proposed meaning. After successful admission,
 * materialize replaces only these two fields before the one FS constructor.
 */
export interface HpsgInstructionRelationView {
  readonly relationSlots: number;
  relationAtSlot(index: number): HpsgInstructionRelation | undefined;
  readonly markerSlots: number;
  markerAtSlot(index: number): HpsgInstructionRelationMarker | undefined;
  materialize(synsem: HpsgSynsem): HpsgSynsem;
}
