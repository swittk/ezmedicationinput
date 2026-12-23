import { keyParts, type CompositionMember, type CompositionProgram, type ControlMarker } from "../../domain";
import type { HpsgUtteranceLink } from "../../../hpsg/utterance-model";

interface Tail {
  readonly previous: CompositionProgram;
  readonly appended: CompositionMember;
  readonly edge: HpsgUtteranceLink;
  readonly count: number;
}
const tails = new WeakMap<CompositionProgram, Tail>();

/** The chart extends this family in constant space per appended member.
 * Materialize only when a consumer actually reads the selected program. */
export function appendIndependent(previous: CompositionProgram, marker: ControlMarker, member: CompositionMember): CompositionProgram {
  const count = tails.get(previous)?.count ?? previous.members.length;
  const edge: HpsgUtteranceLink = {kind:"independent", implicit:true, from:count-1, to:count, sourceRange:marker.sourceRange};
  const tail = {previous, appended:member, edge, count:count+1};
  let flat: {members:CompositionMember[];links:HpsgUtteranceLink[]} | undefined;
  function materialize() {
    if (flat) return flat;
    const history: Tail[] = [];
    let part: Tail | undefined = tail;
    let first = previous;
    while (part) {history.push(part); first = part.previous; part = tails.get(first);}
    const members = first.members.slice(), links = first.links.slice();
    for (let i=history.length-1;i>=0;i--) {members.push(history[i].appended); links.push(history[i].edge);}
    return flat = {members,links};
  }
  const result: CompositionProgram = {
    key: [previous, "independent", ...keyParts(marker.key), ...keyParts(member.key)],
    get members() { return materialize().members; },
    get links() { return materialize().links; }
  };
  tails.set(result,tail);
  return result;
}
