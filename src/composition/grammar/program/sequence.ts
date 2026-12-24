import { keyParts, type CompositionMember, type CompositionProgram } from "../../domain";
import type { SemanticKey } from "../../kernel";
import type { HpsgUtteranceLink } from "../../../hpsg/utterance-model";

interface Tail {
  readonly previous: CompositionProgram;
  readonly group:CompositionProgram;
  readonly markerKey:SemanticKey;
  readonly edge: HpsgUtteranceLink;
  readonly count: number;
}
const tails = new WeakMap<CompositionProgram, Tail>();

/** The chart extends this family in constant space per appended member.
 * Materialize only when a consumer actually reads the selected program. */
export function terminalGroup(program:CompositionProgram):CompositionProgram { return tails.get(program)?.group??program; }
export function lastProgramMember(program: CompositionProgram): CompositionMember {
  const group=terminalGroup(program);return group.members[group.members.length-1];
}
export function appendMember(previous: CompositionProgram, member: CompositionMember, link: Omit<HpsgUtteranceLink,"from"|"to">, markerKey: SemanticKey): CompositionProgram {
  return appendGroup(previous,{key:member.key,members:[member],links:[]},link,markerKey);
}

export function appendGroup(previous:CompositionProgram, group:CompositionProgram, link: Omit<HpsgUtteranceLink,"from"|"to">, markerKey: SemanticKey): CompositionProgram {
  const count = tails.get(previous)?.count ?? previous.members.length;
  const edge: HpsgUtteranceLink = {...link, from:count-1, to:count};
  const tail = {previous, group, edge, markerKey, count:count+group.members.length};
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

/** Ordinals decorate the selected realization, never chart admission. A
 * complete selected right group keeps its own internal order, links, amounts
 * and alternative identities; this operation never traverses the left history. */
export function appendAtPhase(previous:CompositionProgram,group:CompositionProgram,
 link:Omit<HpsgUtteranceLink,"from"|"to">,markerKey:SemanticKey,advance:boolean):CompositionProgram {
  const offset=(lastProgramMember(previous)?.phase??0)+(advance?1:0);
  if(!offset)return appendGroup(previous,group,link,markerKey);
  const members:CompositionMember[]=[];for(const m of group.members)members.push({...m,phase:(m.phase??0)+offset});
  return appendGroup(previous,{key:group.key,members,links:group.links},link,markerKey);
}


/** Only the adjoining complete course can receive its local restriction.
 * The original hard/phase edge preserves any earlier independent program.
 * A coordinated or explicitly headed group remains one selected operand. */
export function refineTerminalCourse(program:CompositionProgram,change:(course:CompositionProgram)=>CompositionProgram):CompositionProgram{
 const t=tails.get(program);
 return t&&(t.edge.implicit||t.edge.phaseBoundary)?appendGroup(t.previous,change(t.group),t.edge,t.markerKey):change(program);
}

/** A selected terminal relation may refine its one earlier operand without
 * materializing or changing any other predecessor or branch. */
export function replaceTerminalUnit(program:CompositionProgram,m:CompositionMember):CompositionProgram{
  const group={key:m.key,members:[m],links:[]};
  const tail=tails.get(program);
  return tail?appendGroup(tail.previous,group,tail.edge,tail.markerKey):group;
}

/** Change only the selected rightmost member. Earlier history stays packed;
 * no new admission or unseen clinical argument is inferred. */
export function refineTerminalMember(program:CompositionProgram,refine:(m:CompositionMember)=>CompositionMember):CompositionProgram {
  const right:Tail[]=[];let last=program,t:Tail|undefined;
  while((t=tails.get(last))){right.push(t);last=t.group;}
  const members=last.members.slice();members[members.length-1]=refine(members[members.length-1]);
  let result:CompositionProgram={key:[last,members[members.length-1]],members,links:last.links};
  for(let i=right.length-1;i>=0;i--){const p=right[i];result=appendGroup(p.previous,result,p.edge,p.markerKey);}
  return result;
}
