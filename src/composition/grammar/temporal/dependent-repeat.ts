import type {GrammarFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,literal,oneOf,fromRight,slot} from "../../bounded";
import {is} from "../../kernel";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import type {Transition} from "./phase-reference";
import type {CompositionMember} from "../../domain";
import {lexicalMeasuredHead} from "../action/certified-ports";
import type {LexicalHead} from "../action/terms";
import {courseBody} from "../program/completion";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {lastProgramMember,replaceTerminalUnit} from "../program/sequence";
import {standingTime} from "./intersection";
import type {TimeValue} from "./values";
import {realizeOwnedTime} from "./owned-time";
import {openPositivePredecessor,selectedStep} from "./positive-phase";
/** A genuinely finite Repeat with an independent cadence licenses an
 * administration only upon discharge by ONE preceding positive regimen.
 * The selected Amount, Method, Route and Site are the very same original
 * operands; the repeated occurrence owns its new schedule. Neither a
 * classified cap alone, a procedure, nor an unresolved group is an antecedent. */
const head=boundedPort<{},LexicalHead>("repeat.elided-argument",{});
type Tail={tail:"single"|"nonpositive"};
const outcomes={tail:oneOf("single","nonpositive")};
const cadence=boundedPort<Tail,TimeValue>("repeat.authored-timing",outcomes);
const demand=boundedPort<Tail, {head:LexicalHead;time:TimeValue}>("repeat.requires-original-administration",outcomes);
function retained(m:CompositionMember,h:LexicalHead,t:TimeValue,marker:Transition):CompositionMember{
 const span={start:h.source.range.start,end:t.range.end},text=h.source.input.slice(span.start,span.end);
 const args=[...h.frame.args];for(const c of t.daughters??[]){
  // Here a counted visit is an argument of the instruction, not a new
  // administration, time-of-day or a quantity of medicinal product.
  const a=c.argument;
  args.push((c.value.count!==undefined||c.value.countMax!==undefined)&&a.quantity?
   {...a,role:AdviceArgumentRole.Amount,normalized:"dose",quantity:{...a.quantity,unit:"dose"}}:a);
 }
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:text,args}),v=m.synsem.valence;
 return {...m,key:[m,frame],temporalBoundary:{before:m.temporalBoundary?.before},sourceRange:{start:m.sourceRange.start,end:span.end},synsem:{...m.synsem,cont:marker.kind==="then"?{...m.synsem.cont,
  instructionRelations:[...(m.synsem.cont.instructionRelations??[]),{kind:AdviceRelation.Then,
    from:{administration:true,sourceRange:m.administration!.owner.span},to:{action:frame,sourceRange:span},sourceRange:marker.sourceRange}]}:m.synsem.cont,valence:{...v,
  instructionActions:[...(v.instructionActions??[]),frame],instructionDirectives:[...(v.instructionDirectives??[]),{...h.directive,frame}],
  instructions:[...(v.instructions??[]),{frames:[frame],text,wordingIntent:"selected-action-or-source",attachment:"independent"}]}}};
}
export const dependentRepeatRules:GrammarFamily["phraseRules"]=[
 deriveUnary({id:"repeat.present-dependent-head",input:lexicalMeasuredHead,out:head,requires:[is(slot(lexicalMeasuredHead,"use"),"repeat")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"repeat.cadence-license",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),true)],
  assign:{tail:literal("single")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"repeat.nonstanding-timing",input:standingTime,out:cadence,requires:[is(slot(standingTime,"cadence"),false)],
  assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"repeat.select-local-timing",left:head,right:cadence,out:demand,assign:{tail:fromRight("tail")},selectedInputs:"both",
  realize:(_f,h,t)=>({head:h.value,time:t.value})}),
 deriveBinary({id:"repeat.bind-unique-antecedent",left:openPositivePredecessor,right:demand,out:courseBody,atStart:true,
  leftRequires:[is(slot(openPositivePredecessor,"tail"),"single")],assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(f,b,r)=>{
    const {previous,marker}=b.value,{head:h,time:t}=r.value,prior=lastProgramMember(previous),d=prior.administration!;
    if(f.tail==="nonpositive")return replaceTerminalUnit(previous,retained(prior,h,t,marker));
    const local:CompositionMember={key:[h,d.owner,d.quantity],sourceRange:h.source.range,
      administration:{owner:h.frame,quantity:d.quantity},temporalBoundary:{before:h.frame,after:h.frame},
      synsem:{head:{dose:d.quantity,method:prior.synsem.head.method,route:prior.synsem.head.route},
       valence:{site:prior.synsem.valence.site},cont:{}}};
    const selected=realizeOwnedTime(local,t,h.frame,"administration");
    return selectedStep(previous,{key:selected.key,members:[selected],links:[]},marker,h.frame);
  }})
];
