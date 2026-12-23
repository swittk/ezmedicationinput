import {boundedPort,deriveBinary,deriveUnary,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {positiveMeasuredTerm,positiveLocalTerm} from "../program/completion";
import {courseSpan} from "./treatment-cycle";
import type {CompositionMember} from "../../domain";
import type {HpsgInstructionFeature} from "../../../hpsg/signature";
import type {Source} from "../action/terms";
import type {BoundSort,SelectedBound,BoundPeriod} from "./course-bounds";

type Bound={mode:"for"|"total"|"upper";sort:BoundSort;precision:"point"|"range"};
type Report={source:Source;note:HpsgInstructionFeature};
const report=boundedPort<{},Report>("bound.review-only",{});
function retained(b:SelectedBound,end:Source,scope:"dosage"|"period"):Report{
 const first=b.governor,last=end,range={start:first.range.start,end:last.range.end},text=first.input.slice(range.start,range.end);
 const source={...first,last:last.last,range,text};
 return {source,note:{attachment:"administration",text,textualMaximum:{scope,valueAsText:b.sort==="amount"?"quantity":"count"},
  evidence:[{rule:"bound.review-only",clinicalKind:"unresolved",spans:[{...range,text}]}]}};
}
/** An upper bound with no numerical denominator, or a range that does not
 * name a unique ceiling, is a patient instruction, never an Amount or Time.
 * Its original host may retain its own due and supplied units. */
export function reviewOnlyLimits(bound:Port<Bound,SelectedBound>,period:Port<{sort:BoundSort;precision:"point"|"range"},SelectedBound&{period:BoundPeriod;end:Source}>){
 const upper=is(slot(bound,"mode"),"upper"),amount=is(slot(bound,"sort"),"amount"),range=is(slot(bound,"precision"),"range");
 const plain=(id:string,requires:typeof upper[])=>deriveUnary({id,input:bound,out:report,requires,assign:{},selectedInputs:"left",realize:(_f,b)=>retained(b.value,b.value.q.source,"dosage")});
 return [
  plain("bound.quantity-without-period",[upper,amount]),
  plain("bound.indeterminate-count",[upper,range,is(slot(bound,"sort"),"visits")]),
  deriveUnary({id:"bound.unresolved-period-range",input:period,out:report,requires:[is(slot(period,"precision"),"range")],assign:{},selectedInputs:"left",realize:(_f,b)=>retained(b.value,b.value.end,"period")}),
  // FOR qualifies the wording, but does not supply a per-period denominator.
  deriveBinary({id:"bound.qualified-quantity-without-period",left:bound,right:courseSpan,out:report,leftRequires:[upper,amount],assign:{},selectedInputs:"both",realize:(_f,b,t)=>retained(b.value,t.value.lexicalSource!,"dosage")}),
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
