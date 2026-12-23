import {type CompositionMember,keyParts} from "../../domain";
import type {AdviceFrame} from "../../../types";
import type {TimeValue} from "./values";
/** Pure chosen-proof realization: the accepted argument is attached once to
 * its exact source owner. This cannot admit a branch or inspect another path. */
export function realizeOwnedTime(m:CompositionMember,t:TimeValue,owner:AdviceFrame,selectedScope:"administration"|"procedure",schedule=t.schedule):CompositionMember {
 const {head,valence}=m.synsem,{temporal}=valence,start=Math.min(m.sourceRange.start,t.range.start),end=Math.max(m.sourceRange.end,t.range.end);
 const constraints=t.daughters?.map(d=>({...d,owner,selectedScope}))??[{value:t.schedule,sourceRange:t.range,owner,selectedScope}];
 return {...m,key:[...keyParts(m.key),...t.origins],sourceRange:{start,end},synsem:{...m.synsem,
  head:{...head,schedule:selectedScope==="administration"?schedule:{...schedule,attachmentClass:"procedure"}},valence:{...valence,
   temporal:{...temporal,constraints:[...(temporal?.constraints??[]),...constraints]}}}};
}
