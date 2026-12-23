import type {HpsgScheduleFeature} from "../../../hpsg/signature";
/** Every temporal feature future intersection/attachment is allowed to see.
 * Per-occurrence times, original owners and source histories belong to selected
 * evidence. Bounds below are extreme authored values, not alternative lists. */
export interface TimeDomain {readonly slots:number;readonly accepts:number;readonly weekday:boolean;readonly complement:boolean;
 readonly start?:string;readonly end?:string}
export const Procedure=1, Administration=2;
export function timeDomain(s:HpsgScheduleFeature,slots:number):TimeDomain{return {slots,
 accepts:s.attachmentClass==="procedure"?Procedure:s.attachmentClass==="administration"?Administration:Procedure|Administration,
 weekday:!!s.dayOfWeek,complement:s.timingReference==="previous-weekday-complement",start:s.boundsStart,end:s.boundsEnd};}
export function compatibleDomains(a:TimeDomain,b:TimeDomain):boolean{return !(a.slots&b.slots) && !!(a.accepts&b.accepts) &&
 !(a.weekday&&b.complement||b.weekday&&a.complement) && !(a.start&&b.end&&a.start>b.end || b.start&&a.end&&b.start>a.end);}
/** Necessary AND sufficient for a later articulation to be accepted by
 * every branch using exactly the same binary compatibility predicate. */
export function alternativeDomain(a:TimeDomain,b:TimeDomain):TimeDomain|undefined{
 if(a.slots!==b.slots || !(a.accepts&b.accepts))return;
 return {slots:a.slots,accepts:a.accepts&b.accepts,weekday:a.weekday||b.weekday,complement:a.complement||b.complement,
  start:!b.start || a.start && a.start>b.start ? a.start:b.start,end:!b.end || a.end && a.end<b.end ? a.end:b.end};
}
export const domainLayout={slots:true as const,accepts:true as const,weekday:true as const,complement:true as const,start:true as const,end:true as const};
