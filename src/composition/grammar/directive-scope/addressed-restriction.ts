import {boundedPort,deriveUnary,deriveBinary,literal,slot,fromLeft,fromRight} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {CoverResult} from "../../kernel/selection-cover";
import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import {anatomicalSelections} from "../anatomy/selection-semantics";
import {selectedAddressLayout,copySelectedAddress,flag,measuredMemberPort,type SelectedAddress} from "../action/certified-ports";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {positiveLocalTerm,selectedMember} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {projectDoseReference} from "./dose-reference";
import type {Governed} from "./scope-attachment";

/** A physically selected restriction, not a query against an arbitrary
 * previous schedule. Only the finite registered projection is visible in
 * the chart. Original clinical graphs are attached on the winning proof. */
export type Effect=(m:CompositionMember,partial:boolean,span:SelectedTokenSpan)=>CompositionMember;
export const addressedRestriction=boundedPort<SelectedAddress,Effect>("directive-reference.selected-restriction",selectedAddressLayout);
const positive=boundedPort<SelectedAddress,CompositionProgram>("directive-reference.located-prescription",selectedAddressLayout);
export function guardedRestriction(warning:Governed):Effect{
 return (m,partial,span)=>projectDoseReference(m,warning,partial,span).members[0];
}
type Demand={effect:Effect;extent:SelectedTokenSpan;member?:CompositionMember;rest?:Demand;mark?:ControlMarker;connector?:ControlMarker;match?:CoverResult};

const matchBit=boundedPort<SelectedAddress&{hit:boolean},Demand>("directive-reference.address-bearing-sequence",{...selectedAddressLayout,hit:flag});
// An unresolved original target is the same relation at every conjunct. The
// coordinator carries its previous match bit, never an administration list.
const pending=boundedPort<SelectedAddress&{hit:boolean},Demand>("directive-reference.original-target-obligation",{...selectedAddressLayout,hit:flag});
const carryAddress=copySelectedAddress(fromRight);
function build(x:Demand):CompositionProgram{
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 for(let n:Demand|undefined=x;n?.member;n=n.rest){members.push(n.match==="disjoint"?n.member:n.effect(n.member,n.match==="unresolved",n.extent));
  if(n.mark)links.push({kind:"coordination",from:members.length-1,to:members.length,sourceRange:n.mark.sourceRange});}
 return {members,links,key:[x]};
}
/** One signed address applies to every true conjunct satisfying all of its
 * selected qualifiers. A proved difference in one dimension is sufficient;
 * missing distinctions keep the original target unresolved. */
function bindTarget(match:CoverResult){
 const hit=match!=="disjoint",ids={contains:"matching",disjoint:"distinct",unresolved:"selective"};
 return deriveBinary({id:"directive-reference."+ids[match]+"-recipient",left:positive,right:pending,out:matchBit,fromRegion:clinicalSourceRegion.followingSuffix,
  cover:{table:anatomicalSelections,member:"prescribedSite",selector:"prescribedSite",result:match,
   qualifiers:[["prescribedUnit","prescribedUnit"],["methodIdentity","methodIdentity"]]},
  assign:{...carryAddress,hit:hit?literal(true):fromRight("hit")},selectedInputs:"both",realize:(_f,m,d)=>{
   const r=d.value;return {effect:r.effect,extent:r.extent,member:m.value.members[0],rest:r.member?r:undefined,mark:r.connector,match};}});}
export const addressedRestrictionRules=[
 ...[measuredMemberPort,timedMeasuredMemberPort].map(input=>deriveUnary({id:"directive-reference.located-receiver/"+input.id,input,out:positive,
  assign:copySelectedAddress(fromLeft),selectedInputs:"left",realize:(_f,m)=>selectedMember(m)})),
 deriveBinary({id:"directive-reference.open-target-obligation",left:punctuationPort,right:addressedRestriction,out:pending,
  leftRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:{...carryAddress,hit:literal(false)},selectedInputs:"right",
  realize:(_f,_p,w)=>({effect:w.value,extent:{start:w.start,end:w.end}})}),
 bindTarget("contains"),bindTarget("disjoint"),bindTarget("unresolved"),
 deriveBinary({id:"directive-reference.preceding-conjunct",left:connectivePort,right:matchBit,out:pending,fromRegion:clinicalSourceRegion.followingSuffix,
   leftRequires:[is(slot(connectivePort,"kind"),"and")],assign:{...carryAddress,hit:fromRight("hit")},selectedInputs:"both",
   realize:(_f,c,r)=>({...r.value,connector:c.value})}),
 deriveUnary({id:"directive-reference.discharge-site-group",input:matchBit,out:positiveLocalTerm,requires:[is(slot(matchBit,"hit"),true)],assign:{tail:literal("qualified")},selectedInputs:"left",realize:(_f,x)=>build(x.value)})
];
