import {boundedPort,deriveUnary,deriveBinary,literal,slot,fromLeft,fromRight} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {CoverResult} from "../../kernel/selection-cover";
import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import {anatomicalSelections} from "../anatomy/selection-semantics";
import {selectedAddressLayout,copySelectedAddress,flag,measuredMemberPort,type SelectedAddress} from "../action/certified-ports";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {positiveLocalTerm,selectedMember,completeCourse} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {projectDoseReference} from "./dose-reference";
import {applyPosition} from "./selected-clock-restriction";
import type {Governed} from "./scope-attachment";

/** A physically selected restriction, not a query against an arbitrary
 * previous schedule. Only the finite registered projection is visible in
 * the chart. Original clinical graphs are attached on the winning proof. */
export interface Effect {
 apply:(m:CompositionMember,partial:boolean,span:SelectedTokenSpan)=>CompositionProgram|undefined;
 // Original signed instruction, without inventing a beneficiary.
 unbound:()=>CompositionMember;
}
export const addressedRestriction=boundedPort<SelectedAddress&{siteRequired:boolean},Effect>("directive-reference.selected-restriction",{...selectedAddressLayout,siteRequired:flag});
const positive=boundedPort<SelectedAddress,CompositionProgram>("directive-reference.located-prescription",selectedAddressLayout);
export function guardedRestriction(warning:Governed,visit=false):Effect{
 return {apply:(m,partial,span)=>visit&&!partial?applyPosition(m,warning,span):projectDoseReference(m,warning,partial||visit,span),
  unbound:()=>warning};
}
type Demand={effect:Effect;extent:SelectedTokenSpan;seam:{start:number;end:number};member?:CompositionMember;rest?:Demand;mark?:ControlMarker;connector?:ControlMarker;match?:CoverResult};

const matchBit=boundedPort<SelectedAddress&{hit:boolean;siteRequired:boolean},Demand>("directive-reference.address-bearing-sequence",{...selectedAddressLayout,hit:flag,siteRequired:flag});
// An unresolved original target is the same relation at every conjunct. The
// coordinator carries its previous match bit, never an administration list.
const pending=boundedPort<SelectedAddress&{hit:boolean;siteRequired:boolean},Demand>("directive-reference.original-target-obligation",{...selectedAddressLayout,hit:flag,siteRequired:flag});
const carryAddress={...copySelectedAddress(fromRight),siteRequired:fromRight("siteRequired")};
function build(x:Demand,unbound=false):CompositionProgram{
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 let applied=false;
 for(let n:Demand|undefined=x;n?.member;n=n.rest){
  if(n.match==="disjoint")members.push(n.member);
  else {const start=members.length,p=n.effect.apply(n.member,n.match==="unresolved",n.extent);
   if(!p)members.push(n.member);
   else {applied=true;for(const m of p.members)members.push(m);
    for(const e of p.links)links.push({...e,from:e.from+start,to:e.to+start});}}
  if(n.mark)links.push({kind:"coordination",from:members.length-1,to:members.length,sourceRange:n.mark.sourceRange});
 }
 // Releasing a bound reference after one disjoint neighbour would be
 // wrong: an earlier member can be its real target. Only a complete independent block with every
 // registered positive daughter proved disjoint requests the unbound member.
 // The address is already bound by the chart. An explicit clinical dose
 // restriction may be inapplicable to a particular winning dose. Keep the
 // original note exactly once when none of the addressed doses was covered.
 if(unbound||!applied){links.push({kind:"independent",implicit:true,from:members.length-1,to:members.length,sourceRange:x.seam});
  members.push({...x.effect.unbound(),tokenSpans:[x.extent]});}
 return {members,links,key:[x]};
}
/** One signed address applies to every true conjunct satisfying all of its
 * selected qualifiers. A proved difference in one dimension is sufficient;
 * missing distinctions keep the original target unresolved. */
function bindTarget(match:CoverResult){
 const hit=match!=="disjoint",ids={contains:"matching",disjoint:"distinct",unresolved:"selective"};
 return deriveBinary({id:"directive-reference."+ids[match]+"-recipient",left:positive,right:pending,out:matchBit,fromRegion:clinicalSourceRegion.followingSuffix,
  cover:{table:anatomicalSelections,member:"prescribedSite",selector:"prescribedSite",requiredBy:"siteRequired",result:match,
   qualifiers:[["prescribedUnit","prescribedUnit"],["methodIdentity","methodIdentity"]]},
  assign:{...carryAddress,hit:hit?literal(true):fromRight("hit")},selectedInputs:"both",realize:(_f,m,d)=>{
   const r=d.value;return {effect:r.effect,extent:r.extent,seam:r.seam,member:m.value.members[0],rest:r.member?r:undefined,mark:r.connector,match};}});}
export const addressedRestrictionRules=[
 ...[measuredMemberPort,timedMeasuredMemberPort].map(input=>deriveUnary({id:"directive-reference.located-receiver/"+input.id,input,out:positive,
  assign:copySelectedAddress(fromLeft),selectedInputs:"left",realize:(_f,m)=>selectedMember(m)})),
 deriveBinary({id:"directive-reference.open-target-obligation",left:punctuationPort,right:addressedRestriction,out:pending,
  leftRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:{...carryAddress,hit:literal(false)},selectedInputs:"both",
  realize:(_f,p,w)=>({effect:w.value,extent:{start:w.start,end:w.end},seam:{start:p.value.sourceStart,end:p.value.sourceEnd}})}),
 bindTarget("contains"),bindTarget("disjoint"),bindTarget("unresolved"),
 deriveBinary({id:"directive-reference.preceding-conjunct",left:connectivePort,right:matchBit,out:pending,fromRegion:clinicalSourceRegion.followingSuffix,
   leftRequires:[is(slot(connectivePort,"kind"),"and")],assign:{...carryAddress,hit:fromRight("hit")},selectedInputs:"both",
   realize:(_f,c,r)=>({...r.value,connector:c.value})}),
 // A nonpositive complete course is consumed only by the rooted independent
 // program, at its start or after an original hard stop. It is NOT a positive
 // conjunct (nor an antecedent): an unmatched suffix cannot steal a target
 // from an earlier matching member joined in the same clause.
 deriveUnary({id:"directive-reference.all-antecedents-disjoint",input:matchBit,out:completeCourse,requires:[is(slot(matchBit,"hit"),false)],
   assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,x)=>build(x.value,true)}),
 deriveUnary({id:"directive-reference.discharge-site-group",input:matchBit,out:positiveLocalTerm,requires:[is(slot(matchBit,"hit"),true)],assign:{tail:literal("qualified")},selectedInputs:"left",realize:(_f,x)=>build(x.value)})
];
