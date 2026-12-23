import {boundedPort,deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,type RegisteredRule} from "../../kernel";
import {actionSlots,actionLayout,type ActionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {preposedTime,postposedTime,standingTime,roleLayout,roleEquations,independentTimeSlots,selectedUnion,type Occupancy} from "./intersection";
import type {ClinicalAction} from "../action/terms";
import type {TimeValue} from "./values";

/** A head selects one standing schedule without sealing its other valences.
 * Exposure is intrinsic and the slot never reopens. The final original frame
 * (with its selected Amount, Site etc.) owns the schedule at publication. */
export const availableStandingTime=[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedTime"),false)];
function bind(a:ClinicalAction,t:TimeValue):ClinicalAction{return {...a,standingTime:t};}
/** The left-hand schedule and its real head retain only actionable valence
 * and occupied temporal roles. A right modifier may complement, never overwrite,
 * this exact subject. No previously realized schedule is queried by admission. */
const leftTimed=boundedPort<ActionSlots & Occupancy,{action:ClinicalAction;time:TimeValue}>(
 "time.action-left-fringe",{...actionLayout,...roleLayout});
export const openActionTimeRules:readonly RegisteredRule[]=[
 deriveBinary({id:"time.open-action-postposed",left:actionSlots,right:postposedTime,out:actionSlots,
  leftRequires:availableStandingTime,assign:{...forwardSlots(fromLeft),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>bind(a.value,t.value)}),
 deriveBinary({id:"time.open-action-fronted",left:preposedTime,right:actionSlots,out:actionSlots,
  rightRequires:availableStandingTime,assign:{...forwardSlots(fromRight),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,t,a)=>bind(a.value,t.value)}),
 deriveBinary({id:"time.action-selects-left-roles",left:standingTime,right:actionSlots,out:leftTimed,
  rightRequires:availableStandingTime,assign:{...forwardSlots(fromRight),...roleEquations(fromLeft)},selectedInputs:"both",
  realize:(_f,t,a)=>({action:a.value,time:t.value})}),
 deriveBinary({id:"time.action-complementary-right-roles",left:leftTimed,right:standingTime,out:actionSlots,
  compatibleOperandsOf:independentTimeSlots,assign:{...forwardSlots(fromLeft),selectedTime:literal(true)},selectedInputs:"both",
  realize:(_f,l,r)=>bind(l.value.action,selectedUnion(l.value.time,r.value))})
];
