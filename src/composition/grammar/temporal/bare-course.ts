import {deriveBinary,fromLeft,slot} from "../../bounded";
import {isOneOf,type Port,type Unary} from "../../kernel";
import {courseLength} from "./course-bounds";
import {selectedUnion} from "./intersection";
import {measuredDuration} from "./period-port";
import type {TimeValue} from "./values";

/** A bare civil measure is a course only on an actual positively licensed
 * measured recipient. It is not a general Time atom, stop, cap or interval. */
export function bindBareCourse<I extends object,A>(d:{id:string;port:Port<I,A>;eligible:Unary<I,I,A,A>["requires"];
 assign:{[K in keyof Required<I>]:ReturnType<typeof fromLeft>};time:(a:A)=>TimeValue|undefined;bind:(a:A,t:TimeValue)=>A}){
 return deriveBinary({id:d.id,left:d.port,right:measuredDuration,out:d.port,leftRequires:d.eligible,
  rightRequires:[isOneOf(slot(measuredDuration,"basis"),"fixed-civil","calendar")],assign:d.assign,selectedInputs:"both",
  realize:(_f,a,t)=>{const span=courseLength(t.value),time=d.time(a.value);return d.bind(a.value,time?selectedUnion(time,span):span);}});
}
