import { sole } from "./procedure-sequence-domains";
import { openEventDisplacement, selectedEventNominalOrigin, type HpsgEventSelection } from "./event-constituents";
import type { EventTiming } from "../types";
import type { HpsgSign } from "./signature";

type LexicalBoundaries = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** Verify the shared nominal group once. Its directional head and each
 * actual connector are consumed by the registered Event construction. */
export function selectedDirectionalNominals(starts: LexicalBoundaries, at: number, end: number,
  combine: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined
): { coordinated: HpsgSign; selected: HpsgEventSelection; initial: HpsgEventSelection;
  reviewMarker?: HpsgSign } | undefined {
  const first = sole(starts[at], sign => sign.type === "event-complement-phrase" &&
    sign.synsem.cont.eventSelections?.length === 1);
  const initial = first?.synsem.cont.eventSelections?.[0];
  if (!first || !initial || initial.representation !== "schedule" || initial.owner ||
      initial.daughters.length !== 1 || !openEventDisplacement(initial) ||
      !initial.daughters[0].nominal.event) return;
  let coordinated = first, selected = initial;
  let coordination: "conjunction" | "disjunction" | undefined;
  // Each selected timing value can certify one position. A duplicate or
  // unresolved nominal leaves this closed-product shortcut unproved.
  const timing = initial.timing?.schedule.when?.[0];
  if (!timing) return;
  const positions = new Set<EventTiming>([timing]);
  while (coordinated.span.end < end) {
    const connector = sole(starts[coordinated.span.end], sign => sign.type === "event-coordinator-sign");
    const cue = connector?.synsem.cont.eventSyntax;
    if (connector && cue?.kind !== "connector") return;
    const nominal = sole(starts[connector?.span.end ?? coordinated.span.end], sign => sign.synsem.cont.eventSyntax?.kind === "nominal");
    if (!connector && !nominal) break;
    const noun = nominal?.synsem.cont.eventSyntax;
    if (!nominal || noun?.kind === "nominal" && noun.nominal.kind === "qualified-meal") {
      if (!connector) break;
      return coordinated === first ? { coordinated, selected, initial, reviewMarker: connector } : undefined;
    }
    const tail = connector ? combine(connector, nominal) : nominal;
    const full = tail && combine(coordinated, tail);
    const value = full?.synsem.cont.eventSelections?.[0], last = value?.daughters[selected.daughters.length];
    // An adjacent nominal may itself satisfy the registered coordinated-meal
    // equation. It does not supply an invented coordinator or a second head.
    if (!connector && !full) break;
    if (!full || !value || !value.coordination || coordination && coordination !== value.coordination ||
        cue?.kind === "connector" && cue.coordination !== value.coordination ||
        !connector && value.coordination !== "conjunction" || value.representation !== "schedule" || value.daughters.length !== selected.daughters.length + 1 ||
        !last?.nominal.event || connector && !last.bare ||
        noun?.kind !== "nominal" || selectedEventNominalOrigin(last.nominal) !== selectedEventNominalOrigin(noun.nominal) ||
        last.relation !== initial.daughters[0].relation || !openEventDisplacement(value)) return;
    const known = last.timing ?? value.timing?.schedule.when?.[value.daughters.length - 1] ??
      value.timing?.schedule.eventAlternatives?.[value.daughters.length - 1]?.when?.[0];
    if (!known || positions.has(known)) return;
    positions.add(known);
    coordinated = full;
    selected = value;
    coordination = value.coordination;
  }
  if (!coordination || selected.daughters.length < 2 || selected.coordination !== coordination) return;
  return { coordinated, selected, initial };
}
