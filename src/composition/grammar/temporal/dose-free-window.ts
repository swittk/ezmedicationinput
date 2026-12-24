import {boundedPort} from "../../bounded";
import type {Window} from "./origin-heading";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {AdviceArgumentRole} from "../../../types";
import type {CompositionProgram} from "../../domain";
import {instructionMember} from "../directive-scope/publication";
import type {SignedAction} from "../directive-scope/signed-result";

export type SignedWindow={action:SignedAction;w:Window};
export const sourceSignedWindow=boundedPort<{},SignedWindow>("phase.original-dose-free-window",{});
/** A real signed action owns the original interval, whether its source used
 * indexed treatment days or two explicitly anchored boundaries. */
export function selectDoseFreeWindow(a:SignedAction,input:string,range:{start:number;end:number},i18n:Record<string,string>,normalized:string):SignedAction{
 const span={start:a.start,end:range.end};
 const arg={i18n,normalized,role:AdviceArgumentRole.Time,authoredPhrase:true as const,text:input.slice(range.start,range.end),span:range};
 const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,span,sourceText:input.slice(span.start,span.end),args:[...a.frame.args,arg]});
 return {...a,...span,frame,input,directive:{...a.directive,frame},target:a.target&&{...a.target,frame}};
}
export function singleProhibition(a:SignedAction):CompositionProgram{
 const m=instructionMember([a],a.frame.span,[a.frame]);return {key:m.key,members:[m],links:[]};
}
/** Difference of two half-open, genuinely comparable original intervals.
 * Undefined comparison means unknown, never an inferred common origin.
 * Only a single surviving edge can be represented without splitting a dose. */
export function remainingInterval<T>(from:T,to:T,exceptFrom:T,exceptTo:T,order:(a:T,b:T)=>number|undefined):"unchanged"|"startAfter"|"endBefore"|"unrepresented"{
 const left=order(to,exceptFrom),right=order(from,exceptTo);
 if(left!==undefined&&left<=0||right!==undefined&&right>=0)return "unchanged";
 const lo=order(exceptFrom,from),hi=order(exceptTo,to),span=order(exceptFrom,exceptTo);
 if(lo===undefined||hi===undefined||span===undefined||span>=0)return "unrepresented";
 return lo<=0&&hi<0?"startAfter":lo>0&&hi>=0?"endBefore":"unrepresented";
}
