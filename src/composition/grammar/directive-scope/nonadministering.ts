import {boundedPort,deriveUnary,fromLeft,literal,finiteMeet,oneOf,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {CompositionProgram,CompositionMember} from "../../domain";
import type {Token} from "../../../parser-state";
import {independentBlocks} from "../program/independent";
import {completedUtterance,selectedMember,type MemberRequirements} from "../program/completion";

type Obligation={hasReference:boolean};
const state={hasReference:oneOf(false,true)};
// A completed original withholding can stand alone with independently
// proved NONMEDICAL care. It may not pass as a completed local directive:
// a later measured member can still be the recipient of this hold.
export const nonadministeringTerm=boundedPort<Obligation,CompositionProgram>("directive-reference.nonadministering-term",state);
const body=boundedPort<Obligation,CompositionProgram>("directive-reference.nonadministering-body",state);
const paused=boundedPort<Obligation,{previous:CompositionProgram;marker:Token}>("directive-reference.nonadministering-boundary",state);

export function offerNonadministeringMember<I extends object>(p:Port<I,CompositionMember>,hasReference:boolean,requires?:MemberRequirements<I>){
 return deriveUnary({id:"directive-reference.nonadministering/"+p.id,input:p,out:nonadministeringTerm,requires,assign:{hasReference:literal(hasReference)},
  selectedInputs:"left",realize:(_f,m)=>selectedMember(m)});
}
export const nonadministeringBlocks=independentBlocks("directive-reference.unbound",nonadministeringTerm,body,paused,completedUtterance,
 {hasReference:fromLeft("hasReference")},{hasReference:fromLeft("hasReference")},{hasReference:finiteMeet("hasReference","hasReference",true,false)},[is(slot(body,"hasReference"),true)]);
