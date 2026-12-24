import {boundedPort,deriveBinary,deriveUnary,slot,fromLeft} from "../../bounded";
import {is,isOneOf,type Port,type RegisteredRule} from "../../kernel";
import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import {positiveCareMember} from "../action/certified-care";
import {clinicalSourceRegion} from "../program/source-region";
import {selectedMember} from "../program/completion";
import {connectivePort} from "../program/markers";
import {joinCare} from "../procedure/local-step-sequence";

interface Step { op:ControlMarker;span:SelectedTokenSpan;care:CompositionProgram;next?:Step }
type F={role:"medication"|"instruction"|"unmeasured-treatment"|"dose-reference"|"subset-reference"};
/** A marked condition may select a coordinated consequent. A following
 * independently affirmative care action keeps its own polarity and cannot
 * supply a medication recipient. Recursion is rooted at the genuine right
 * boundary; only the selected proof contains the care sequence. */
export function coordinatedConsequents(atom:Port<F,CompositionMember>,group:Port<F,CompositionMember>):RegisteredRule[]{
 const tail=boundedPort<{},Step>("directive-scope.consequent-care-tail",{}),
  rest=boundedPort<{}, {care:CompositionProgram;next?:Step}>("directive-scope.consequent-care-exterior",{});
 const suffix={fromRegion:clinicalSourceRegion.suffix};
 return [
 deriveUnary({id:"directive-scope.terminal-care",input:positiveCareMember,out:rest,...suffix,assign:{},selectedInputs:"left",realize:(_f,m)=>({care:selectedMember(m)})}),
 deriveBinary({id:"directive-scope.next-care",left:positiveCareMember,right:tail,out:rest,...suffix,assign:{},selectedInputs:"both",realize:(_f,m,t)=>({care:selectedMember(m),next:t.value})}),
 deriveBinary({id:"directive-scope.additive-care",left:connectivePort,right:rest,out:tail,...suffix,leftRequires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"both",realize:(_f,m,t)=>({...t.value,op:m.value,span:{start:m.start,end:m.end}})}),
 deriveBinary({id:"directive-scope.coordinated-consequent",left:atom,right:tail,out:group,...suffix,
  leftRequires:[isOneOf(slot(atom,"role"),"instruction","dose-reference","subset-reference")],assign:{role:fromLeft("role")},selectedInputs:"both",
  realize:(_f,l,t)=>{let p=selectedMember(l);for(let v:Step|undefined=t.value;v;v=v.next)p=joinCare(p,v.care,v.op,v.span);return p.members[0];}})
 ];}