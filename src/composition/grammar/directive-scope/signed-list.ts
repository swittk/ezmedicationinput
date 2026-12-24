import {boundedPort,deriveBinary,deriveUnary,oneOf,literal,slot,fromLeft} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import type {CompositionMember,ControlMarker} from "../../domain";
import {connectivePort} from "../program/markers";
import {punctuationPort} from "../program/terminal";
import {lexicalMeasuredHead,actionSlots} from "../action/certified-ports";
import {directObjectAction} from "../nominal/procedure-object";
import {initialAction} from "../action/initial";
import type {ClinicalAction} from "../action/terms";
import {instructionExterior} from "../coordination/overt-command";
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
type SerialHead={bare:boolean};
const serialHead=boundedPort<SerialHead,List>("directive-scope.eligible-serial-action",{bare:oneOf(false,true)});
const enumerated=boundedPort<SerialHead,List>("directive-scope.overtly-enumerated-heads",{bare:oneOf(false,true)});
const nextItem=boundedPort<{written:boolean},{m?:ControlMarker;r:List}>("directive-scope.marked-serial-remainder",{written:oneOf(false,true)});
function linked(l:List,m:ControlMarker,r:List):List{return {head:l.head,operator:m,next:r};}
function adjacent(l:List,link:{m?:ControlMarker;r:List}):List{
 const {m,r}=link;if(m)return linked(l,m,r);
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
 const region=instructionExterior.withEnds(guard).suffix;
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
 deriveUnary({id:"directive-scope.governed-object-conjunct",input:directObjectAction,out:serialHead,
  requires:[is(slot(directObjectAction,"nonmedication"),true),isOneOf(slot(directObjectAction,"negative"),"finite","switchable")],assign:{bare:literal(false)},
  selectedInputs:"left",realize:(_f,a)=>({head:{bare:a.value}})}),
 // An actual Substance chosen as a direct Object (not an accompaniment,
 // medication amount, modal or product recipient) is equally a closed
 // local complement. Its quantity, if present, measures the substance.
 deriveUnary({id:"directive-scope.governed-substance-conjunct",input:actionSlots,out:serialHead,
  requires:[is(slot(actionSlots,"use"),"none"),is(slot(actionSlots,"directiveMode"),"plain"),is(slot(actionSlots,"selectedAmount"),false),
    is(slot(actionSlots,"selectedMaterial"),true),isOneOf(slot(actionSlots,"material"),"dietary","other"),
    isOneOf(slot(actionSlots,"negative"),"finite","switchable")],
  assign:{bare:literal(false)},selectedInputs:"left",realize:(_f,a)=>({head:{bare:a.value}})}),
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
 // Commas may inherit the actual terminal OR of this very list, not
 // terminate a scope by themselves. A constituent with an occupied Object
 // needs an explicit separator on both sides; only bare heads can abut.
 deriveUnary({id:"directive-scope.bare-serial-head",input:unmarked,out:serialHead,assign:{bare:literal(true)},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"directive-scope.serial-operand",input:serialHead,out:operand,assign:{licensed:literal(false)},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"directive-scope.overt-enumeration-edge",left:serialHead,right:overtContinuation,out:enumerated,fromRegion:region,
    rightRequires:[is(slot(overtContinuation,"licensed"),false)],assign:{bare:fromLeft("bare")},selectedInputs:"both",realize:(_f,l,r)=>linked(l.value,r.value.m,r.value.r)}),
 deriveUnary({id:"directive-scope.unmarked-serial-remainder",input:enumerated,out:nextItem,fromRegion:region,requires:[is(slot(enumerated,"bare"),true)],
    assign:{written:literal(false)},selectedInputs:"left",realize:(_f,r)=>({r:r.value})}),
 deriveBinary({id:"directive-scope.delimited-serial-remainder",left:punctuationPort,right:enumerated,out:nextItem,fromRegion:region,
    leftRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{written:literal(true)},selectedInputs:"both",realize:(_f,p,r)=>({r:r.value,
      m:{kind:"or" as const,listDelimiter:true as const,sourceRange:{start:p.value.sourceStart,end:p.value.sourceEnd},key:[p.value]}})}),
 deriveBinary({id:"directive-scope.continue-implicit-enumeration",left:serialHead,right:nextItem,out:enumerated,fromRegion:region,
    excludes:{left:{bare:false},right:{written:false}},assign:{bare:fromLeft("bare")},selectedInputs:"both",realize:(_f,l,r)=>adjacent(l.value,r.value)}),
 deriveBinary({id:"directive-scope.bind-implicit-enumeration",left:bareGovernor,right:nextItem,out:list.group,fromRegion:region,
    assign:{licensed:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>adjacent(l.value,r.value)}),
 ...list.rules,
 deriveUnary({id:"directive-scope.licensed-list",input:list.group,out,requires:[is(slot(list.group,"licensed"),true)],assign:{},
  selectedInputs:"left",realize:(_f,g)=>actions(g.value)})
];}
