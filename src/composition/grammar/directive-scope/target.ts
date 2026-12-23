import { AdviceArgumentRole, type AdviceArgument } from "../../../types";
import { preserveSelectedActionOrigin } from "../../../action-origin";
import { binary, field, is, present } from "../../kernel";
import { timePort } from "../temporal";
import { TimeSlot } from "../temporal/values";
import { signedPort, type SignedAction } from "./owned-action";
import type { CompositionMember } from "../../domain";

const hasOriginal=field(signedPort,"source",a=>a.input);
const unfilled=field(signedPort,"target.position.open",a=>!!a.target?.targetComplete &&
  !a.target.adviceOnly && !a.target.target.timeOfDay?.length && !a.target.target.when?.length);
const point=field(timePort,"target.position.point",t=>
  t.slots===TimeSlot.Clock && t.schedule.timeOfDay?.length===1 ||
  t.slots===TimeSlot.Anchor && t.schedule.when?.length===1 && t.schedule.offset===undefined &&
    t.schedule.offsetMin===undefined && t.schedule.offsetMax===undefined);
export const negativeTimeRule=binary({id:"directive-scope.withholding-position",
  left:signedPort,right:timePort,out:signedPort,
  leftRequires:[present(hasOriginal),is(unfilled,true)],rightRequires:[is(point,true)],
  apply:({value:a},{value:t})=>{
    const {timeOfDay,when}=t.schedule, input=a.input!;
    const time:AdviceArgument={role:AdviceArgumentRole.Time,text:input.slice(t.range.start,t.range.end),
      normalized:timeOfDay?.[0]??when![0],span:t.range};
    const end=t.range.end,span={start:a.start,end};
    const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,span,sourceText:input.slice(a.start,end),
      args:[...a.frame.args,time]});
    const target={...a.target!,frame,target:{...a.target!.target,...(timeOfDay?{timeOfDay}:{when})},
      targetSource:[...(a.target!.targetSource??[]),t.range]};
    return {...a,frame,target,end};
  }
});

/** A quantified, completed prohibition may coexist as advice next to a
 * provably different standing amount. A merely unfamiliar or unallocated
 * target is not a positive proof of disjointness. No target creates a dose. */
export function independentTarget(a:SignedAction,m:CompositionMember):boolean {
  const target=a.target?.target,actual=m.synsem.head.dose;
  const intended=target?.dose;
  return !!a.target?.targetComplete && !target?.hasUnconsumedSource && !!actual && !!intended &&
    !actual.comparator && !actual.range && !intended.comparator && !intended.range &&
    !!actual.unit && actual.unit===intended.unit && actual.value!==undefined && intended.value!==undefined &&
    actual.value!==intended.value;
}
