import {boundedPort,deriveBinary,deriveUnary,oneOf,literal,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import type {CompositionMember,ControlMarker} from "../../domain";
import {connectivePort} from "../program/markers";
import {punctuationPort} from "../program/terminal";
import {lexicalMeasuredHead,actionSlots} from "../action/certified-ports";
import {directObjectAction} from "../nominal/procedure-object";
import {initialAction} from "../action/initial";
import type {ClinicalAction} from "../action/terms";
import {clinicalSourceRegion} from "../program/source-region";
import type {Lead,LeadFacet} from "./condition";
import {governedSuffix,type OvertLicense,type SuffixOperator} from "../coordination/governed-suffix";
import {inheritOperator,type SignedAction,type SignedValence} from "./signed-result";
import {instructionMember} from "./publication";

type Operand={signed:SignedAction;bare?:never}|{bare:ClinicalAction;signed?:never};
interface List{head:Operand;operator?:ControlMarker;next?:List}
const operand=boundedPort<OvertLicense,List>("directive-scope.original-list-operand",{licensed:oneOf(false,true)});
const connector=boundedPort<SuffixOperator,ControlMarker>("directive-scope.negative-list-operator",{requiresOvert:oneOf(false,true)});
const bareGovernor=boundedPort<{},List>("directive-scope.bare-prohibitive-governor",{});
const additive=boundedPort<{},ControlMarker>("directive-scope.additive-link",{});
const unmarked=boundedPort<{},List>("directive-scope.bare-enumerated-action",{});
const overtContinuation=boundedPort<OvertLicense,{m:ControlMarker;r:List}>("directive-scope.shared-coordinator-with-object",{licensed:oneOf(false,true)});
const enumerated=boundedPort<{},List>("directive-scope.overtly-enumerated-heads",{});
function linked(l:List,m:ControlMarker,r:List):List{return {head:l.head,operator:m,next:r};}
function adjacent(l:List,r:List):List{
 const frame=r.head.bare!.frame,point=frame.span.start;
 // The lexical head, not a fabricated punctuation token, witnesses adjacency.
 return linked(l,{kind:"or",implicit:true,sourceRange:{start:point,end:point},key:[frame]},r);
}
function actions(chain:List):CompositionMember{
 const frames:SignedAction[]=[],links:ControlMarker[]=[];let owner=chain.head.signed!.operator;
 for(let n:List|undefined=chain;n;n=n.next){const original=n.head.signed;
  if(original)owner=original.operator;
  frames.push(original??inheritOperator(owner,n.head.bare!));if(n.operator)links.push(n.operator);}
 return instructionMember(frames,{start:frames[0].start,end:frames[frames.length-1].end},[frames[0].frame,frames[frames.length-1].frame],undefined,links);
}
/** An independently measured, guarded or timed action cannot masquerade as
 * a bare continuation. Each repeated overt marker retains its own source. */
export function signedList(marked:Port<SignedValence,SignedAction>,out:Port<{},CompositionMember>,guard:Port<LeadFacet,Lead>){
 // An independently introduced IF/Unless can take the whole coordinated
 // warning as its subject. The genuine following operator supplies only an
 // end for the original list; the guard must still select its own predicate.
 const region=clinicalSourceRegion.withEnds(guard).suffix;
 const list=governedSuffix("directive-scope.negative-list",operand,connector,linked,{governor:bareGovernor,marker:additive},region,overtContinuation);
 return [
 deriveUnary({id:"directive-scope.argument-free-governor",input:marked,out:bareGovernor,requires:[is(slot(marked,"bareWitness"),true)],
  assign:{},selectedInputs:"left",realize:(_f,s)=>({head:{signed:s.value}})}),
 deriveUnary({id:"directive-scope.additive-scope",input:connectivePort,out:additive,requires:[is(slot(connectivePort,"kind"),"and")],
  assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
 deriveUnary({id:"directive-scope.list-marked",input:marked,out:operand,assign:{licensed:literal(true)},selectedInputs:"left",realize:(_f,s)=>({head:{signed:s.value}})}),
 // A finite original Action may retain its own concrete nondrug Object
 // under the list's overt negator. A separate measured recipient or a
 // medication reference never acquires this right from its surface spelling.
 deriveUnary({id:"directive-scope.governed-object-conjunct",input:directObjectAction,out:operand,
  requires:[is(slot(directObjectAction,"nonmedication"),true),isOneOf(slot(directObjectAction,"negative"),"finite","switchable")],assign:{licensed:literal(false)},
  selectedInputs:"left",realize:(_f,a)=>({head:{bare:a.value}})}),
 deriveUnary({id:"directive-scope.governed-activity-conjunct",input:actionSlots,out:operand,
  requires:[is(slot(actionSlots,"use"),"dependent-medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")],
  assign:{licensed:literal(false)},selectedInputs:"left",realize:(_f,a)=>({head:{bare:a.value}})}),
 deriveUnary({id:"directive-scope.list-unmarked",input:lexicalMeasuredHead,out:unmarked,requires:[isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>({head:{bare:initialAction(h.value)}})}),
 deriveUnary({id:"directive-scope.list-disjunction",input:connectivePort,out:connector,requires:[is(slot(connectivePort,"kind"),"or")],
  assign:{requiresOvert:literal(false)},selectedInputs:"left",realize:(_f,c)=>c.value}),
 deriveUnary({id:"directive-scope.list-conjunction",input:additive,out:connector,
  assign:{requiresOvert:literal(true)},selectedInputs:"left",realize:(_f,c)=>c.value}),
 deriveUnary({id:"directive-scope.list-comma",input:punctuationPort,out:connector,requires:[is(slot(punctuationPort,"kind"),"comma")],
  assign:{requiresOvert:literal(true)},selectedInputs:"left",realize:(_f,c):ControlMarker=>({kind:"and",listDelimiter:true,sourceRange:{start:c.value.sourceStart,end:c.value.sourceEnd},key:[c.value]})}),
 // The complete suffix has one genuine overt OR and an unmarked final
 // daughter. Only authentic bare finite heads may be prepended. The result
 // cannot stand alone: its immediate argument-free negator closes the list.
 deriveUnary({id:"directive-scope.bare-serial-head",input:unmarked,out:operand,assign:{licensed:literal(false)},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"directive-scope.overt-enumeration-edge",left:unmarked,right:overtContinuation,out:enumerated,fromRegion:region,
    rightRequires:[is(slot(overtContinuation,"licensed"),false)],assign:{},selectedInputs:"both",realize:(_f,l,r)=>linked(l.value,r.value.m,r.value.r)}),
 deriveBinary({id:"directive-scope.continue-implicit-enumeration",left:unmarked,right:enumerated,out:enumerated,fromRegion:region,
    assign:{},selectedInputs:"both",realize:(_f,l,r)=>adjacent(l.value,r.value)}),
 deriveBinary({id:"directive-scope.bind-implicit-enumeration",left:bareGovernor,right:enumerated,out:list.group,fromRegion:region,
    assign:{licensed:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>adjacent(l.value,r.value)}),
 ...list.rules,
 deriveUnary({id:"directive-scope.licensed-list",input:list.group,out,requires:[is(slot(list.group,"licensed"),true)],assign:{},
  selectedInputs:"left",realize:(_f,g)=>actions(g.value)})
];}
