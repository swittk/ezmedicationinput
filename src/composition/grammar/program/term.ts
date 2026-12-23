import { factoredPort } from "../../kernel";
import type { CompositionMember, CompositionProgram, ProgramFrontier, ControlMarker } from "../../domain";
export interface IndependentLeft {readonly program:CompositionProgram; readonly marker:ControlMarker}
// An independent connective cannot expose a hidden history to any rule.
export const boundary=factoredPort<ControlMarker,IndependentLeft>("clinical.independent-left",m=>m.key);
// A local term is not an independently composed prefix. True measured status
// is licensed only by every selected original administration receipt.
export interface LocalTerm {readonly last:CompositionMember|null; readonly measured:boolean;readonly exclusive:boolean}
export const term=factoredPort<LocalTerm,CompositionProgram>("clinical.independent-term",{last:true,measured:true,exclusive:true});
/** Grammars accepting a whole local prescription request this port. Internal
 * unparenthesized conjunction operands use term so associativity is finite. */
export const completeTerm=factoredPort<LocalTerm,CompositionProgram>("clinical.complete-local-term",{last:true,measured:true,exclusive:true});
export const termFrontier=(t:LocalTerm):ProgramFrontier=>({last:t.last,carry:null});

// A heading applies to a whole local disjunction, not merely the presence of
// an alternative somewhere inside a wider program.
export function localGroup(p:CompositionProgram):LocalTerm {
  const first=p.members[0]?.choice;let measured=p.members.length>0,one=!!first,different=false;
  for(const m of p.members){if(!m.administration)measured=false;
    if(!m.choice||m.choice.groupId!==first?.groupId)one=false;
    else if(m.choice.branchId!==first?.branchId)different=true;}
  return {last:null,measured,exclusive:one&&different};
}
