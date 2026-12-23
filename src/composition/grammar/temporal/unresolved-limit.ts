import {boundedPort,deriveBinary,deriveUnary,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {positiveMeasuredTerm,positiveLocalTerm} from "../program/completion";
import {magnitude} from "../quantity/magnitude";
import {unclassifiedWords} from "../nominal/source";
import {courseSpan} from "./treatment-cycle";
import type {CompositionMember} from "../../domain";
import type {HpsgInstructionFeature} from "../../../hpsg/signature";
import type {Source} from "../action/terms";
import type {BoundSort,SelectedBound,BoundPeriod} from "./course-bounds";

type Bound={mode:"for"|"total"|"upper";sort:BoundSort;precision:"point"|"range"};
type Report={source:Source;note:HpsgInstructionFeature};
const report=boundedPort<{},Report>("bound.review-only",{});
const unclassifiedQuantity=boundedPort<{},Source>("bound.unclassified-quantity",{});
function excerpt(first:Source,last:Source):Source{const range={start:first.range.start,end:last.range.end},text=first.input.slice(range.start,range.end);
 return {...first,last:last.last,range,text};}
function retained(first:Source,end:Source,sort:BoundSort,scope:"dosage"|"period"|"administration"):Report{
 const source=excerpt(first,end),{range,text}=source;
 return {source,note:{attachment:"administration",text,textualMaximum:{scope,valueAsText:sort==="amount"?"quantity":"count"},
  evidence:[{rule:"bound.review-only",clinicalKind:"unresolved",spans:[{...range,text}]}]}};
}
/** No unique numeric per-event quantity has been declared. Carry the
 * source-bound upper into the normal review-only receiver. */
export function reviewAdministrationMaximum(
 scoped:Port<{basis:"period"|"administration";sort:BoundSort;precision:"point"|"range"},SelectedBound&{end:Source}>){
 return ([["range",is(slot(scoped,"precision"),"range")],["visits",is(slot(scoped,"sort"),"visits")]] as const).map(([key,criterion])=>
   deriveUnary({id:"bound.review-administration/"+key,input:scoped,out:report,requires:[is(slot(scoped,"basis"),"administration"),criterion],
     assign:{},selectedInputs:"left",realize:(_f,b)=>retained(b.value.governor,b.value.end,b.value.sort,"administration")}));
}
/** An upper bound with no numerical denominator, or a range that does not
 * name a unique ceiling, is a patient instruction, never an Amount or Time.
 * Its original host may retain its own due and supplied units. */
export function reviewOnlyLimits(operator:Port<{mode:Bound["mode"]},Source>,bound:Port<Bound,SelectedBound>,period:Port<{sort:BoundSort;precision:"point"|"range"},SelectedBound&{period:BoundPeriod;end:Source}>,civilRolling:Port<{},BoundPeriod>){
 const upper=is(slot(bound,"mode"),"upper"),amount=is(slot(bound,"sort"),"amount"),range=is(slot(bound,"precision"),"range");
 const plain=(id:string,requires:typeof upper[])=>deriveUnary({id,input:bound,out:report,requires,assign:{},selectedInputs:"left",realize:(_f,b)=>retained(b.value.governor,b.value.q.source,b.value.sort,"dosage")});
 return [
  // A genuine number next to original uncovered wording is interpretable
  // only as authored text here. The noun supplies no Unit or dose.
  deriveBinary({id:"bound.unclassified-numerical-quantity",left:magnitude,right:unclassifiedWords,out:unclassifiedQuantity,
   leftRequires:[is(slot(magnitude,"upperPositive"),true)],assign:{},selectedInputs:"both",realize:(_f,n,u)=>excerpt(n.value.source,u.value)}),
  deriveBinary({id:"bound.upper-unknown-quantity",left:operator,right:unclassifiedQuantity,out:report,leftRequires:[is(slot(operator,"mode"),"upper")],
   assign:{},selectedInputs:"both",realize:(_f,h,n)=>retained(h.value,n.value,"amount","dosage")}),
  deriveBinary({id:"bound.review-rolling-calendar",left:bound,right:civilRolling,out:report,leftRequires:[upper],assign:{},selectedInputs:"both",
   realize:(_f,b,p)=>{const {governor,sort,q}=b.value,r=retained(governor,p.value.source,sort,"period");
    if(sort!=="visits"||q.high!==undefined)return r;
    const {textualMaximum:_,...note}=r.note;return {...r,note:{...note,unresolvedMaximum:{scope:"period",count:q.n}}};}}),
  plain("bound.quantity-without-period",[upper,amount]),
  plain("bound.indeterminate-count",[upper,range,is(slot(bound,"sort"),"visits")]),
  deriveUnary({id:"bound.unresolved-period-range",input:period,out:report,requires:[is(slot(period,"precision"),"range")],assign:{},selectedInputs:"left",realize:(_f,b)=>retained(b.value.governor,b.value.end,b.value.sort,"period")}),
  // FOR qualifies the wording, but does not supply a per-period denominator.
  deriveBinary({id:"bound.qualified-quantity-without-period",left:bound,right:courseSpan,out:report,leftRequires:[upper,amount],assign:{},selectedInputs:"both",realize:(_f,b,t)=>retained(b.value.governor,t.value.lexicalSource!,b.value.sort,"dosage")}),
  deriveBinary({id:"bound.attach-selected-report",left:positiveMeasuredTerm,right:report,out:positiveLocalTerm,
   leftRequires:[is(slot(positiveMeasuredTerm,"plural"),false)],assign:{tail:literal("qualified")},selectedInputs:"both",realize:(_f,h,r)=>{
    const p=h.value,m=p.members[0],s=m.synsem,range={start:m.sourceRange.start,end:r.value.source.range.end};
    const updated:CompositionMember={...m,sourceRange:range,tokenSpans:[...m.tokenSpans??[{start:h.start,end:h.end}],{start:r.start,end:r.end}],
      synsem:{...s,valence:{...s.valence,instructions:[...s.valence.instructions??[],r.value.note]}}};
    return {...p,key:[p,r.value],members:[updated]};}}),
  // An unattached modifier is not a synthetic drug administration.
  // The normal source-preserving sentence path keeps its authored words.
 ];
}
