import {boundedPort,deriveBinary,fromLeft,fromRight,literal,oneOf,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {unitBasis,type UnitBasis,type DurationFacet} from "./treatment-cycle";
import type {TimeValue} from "./values";
import {TimeSlot} from "./values";
import {eventGovernor} from "./events";
import {originalCareMember,positiveCareMember} from "../action/certified-care";
import {bindProcedureArguments} from "../procedure/local-time";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import type {CompositionMember} from "../../domain";

/** A relative elapsed measure owns an original governor and a scalar
 * duration, not a cadence or a reference to some other administration.
 * A dependent receiver must supply its own original temporal anchor. */
export const elapsedPoint=boundedPort<{precision:"point";basis:UnitBasis},TimeValue>("time.relative-elapsed-point",{precision:oneOf("point"),basis:unitBasis});
function local(m:CompositionMember,t:TimeValue):CompositionMember{
 const range={start:Math.min(m.sourceRange.start,t.range.start),end:Math.max(m.sourceRange.end,t.range.end)};
 return bindProcedureArguments(m,[t.daughters![0].argument],range,{...m.selectedAction?.localSchedule,...t.schedule})!;
}
export function elapsedPointRules(duration:Port<DurationFacet,TimeValue>){
 return [
  deriveBinary({id:"time.govern-elapsed-point",left:eventGovernor,right:duration,out:elapsedPoint,
   leftRequires:[is(slot(eventGovernor,"physicalRelation"),"after")],rightRequires:[is(slot(duration,"precision"),"point")],
   assign:{precision:literal("point"),basis:fromRight("basis")},selectedInputs:"both",realize:(_f,g,m)=>{
    const {source:s,value,unit}=m.value.magnitude!,h=g.value.source,range={start:h.range.start,end:s.range.end},
      source={...h,last:s.last,range,text:h.input.slice(range.start,range.end)},schedule={relativeAdministrationInterval:{value,unit},sourceRanges:[range]};
    return {lexicalSource:source,range,slots:TimeSlot.Relative,schedule,origins:[h.first,s.first,s.last],magnitude:m.value.magnitude,
      daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Duration,relation:AdviceRelation.After,
       span:s.range,text:s.text,quantity:{value,unit}}}]};
   }}),
  deriveBinary({id:"event.local-elapsed-postposed",left:originalCareMember,right:elapsedPoint,out:positiveCareMember,assign:{owner:fromLeft("owner")},
   selectedInputs:"both",realize:(_f,m,t)=>local(m.value,t.value)}),
  deriveBinary({id:"event.local-elapsed-fronted",left:elapsedPoint,right:originalCareMember,out:positiveCareMember,assign:{owner:fromRight("owner")},
   selectedInputs:"both",realize:(_f,t,m)=>local(m.value,t.value)})
 ];
}
