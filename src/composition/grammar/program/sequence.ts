import { keyParts, type CompositionMember, type CompositionProgram } from "../../domain";
import type { SemanticKey } from "../../kernel";
import type { HpsgUtteranceLink } from "../../../hpsg/utterance-model";

interface Tail {
  readonly previous: CompositionProgram;
  readonly group:CompositionProgram;
  readonly edge: HpsgUtteranceLink;
  readonly count: number;
}
const tails = new WeakMap<CompositionProgram, Tail>();

/** The chart extends this family in constant space per appended member.
 * Materialize only when a consumer actually reads the selected program. */
export function lastProgramMember(program: CompositionProgram): CompositionMember {
  const group=tails.get(program)?.group??program;return group.members[group.members.length-1];
}
export function appendMember(previous: CompositionProgram, member: CompositionMember, link: Omit<HpsgUtteranceLink,"from"|"to">, markerKey: SemanticKey): CompositionProgram {
  return appendGroup(previous,{key:member.key,members:[member],links:[]},link,markerKey);
}

export function appendGroup(previous:CompositionProgram, group:CompositionProgram, link: Omit<HpsgUtteranceLink,"from"|"to">, markerKey: SemanticKey): CompositionProgram {
  const count = tails.get(previous)?.count ?? previous.members.length;
  const edge: HpsgUtteranceLink = {...link, from:count-1, to:count};
  const tail = {previous, group, edge, count:count+group.members.length};
  let flat: {members:CompositionMember[];links:HpsgUtteranceLink[]} | undefined;
  function materialize() {
    if (flat) return flat;
    const history: Tail[] = [];
    let part: Tail | undefined = tail;
    let first = previous;
    while (part) {history.push(part); first = part.previous; part = tails.get(first);}
    const members = first.members.slice(), links = first.links.slice();
    for (let i=history.length-1;i>=0;i--) {
      const {group,edge}=history[i],offset=members.length;
      for (const member of group.members)members.push(member);
      links.push(edge);
      for (const source of group.links)links.push({...source,from:source.from+offset,to:source.to+offset,
        ...(source.cadenceDonor===undefined?{}:{cadenceDonor:source.cadenceDonor+offset})});
    }
    return flat = {members,links};
  }
  const result: CompositionProgram = {
    key: [previous, link.kind, ...keyParts(markerKey), ...keyParts(group.key)],
    get members() { return materialize().members; },
    get links() { return materialize().links; }
  };
  tails.set(result,tail);
  return result;
}
