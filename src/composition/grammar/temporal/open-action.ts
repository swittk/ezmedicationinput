import {courseLength} from "./course-bounds";
import {measuredDuration} from "./period-port";
import {frontedOwnerTime} from "./fronted-owner";
import {deriveBinary,fromLeft,fromRight,literal,slot,finiteMeet} from "../../bounded";
import {is,isOneOf,type RegisteredRule} from "../../kernel";
import {actionSlots,actionLayout} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {openPostposedTime,standingTime,independentTimeSlots,selectedUnion,roleEquations} from "./intersection";
import type {ClinicalAction} from "../action/terms";
import type {TimeValue} from "./values";

/** A head selects one standing schedule without sealing its other valences.
 * The first selected Time remains available as an exact disjoint-role witness. The final original frame
 * (with its selected Amount, Site etc.) owns the schedule at publication. */
export const availableStandingTime=[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedTime"),false)];
function bind(a:ClinicalAction,t:TimeValue):ClinicalAction{return {...a,standingTime:t};}
export const openActionTimeRules:readonly RegisteredRule[]=[
 // An unheaded civil duration can complete the course valence of an actual
 // measured prescription, not a generic Time. Stop's off-period and a
 // procedure's local duration therefore remain with their original actions.
 deriveBinary({id:"bound.unmarked-civil-span",left:actionSlots,right:measuredDuration,out:actionSlots,
  leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"course"),false)],
  rightRequires:[isOneOf(slot(measuredDuration,"basis"),"fixed-civil","calendar")],
  assign:{...forwardSlots(fromLeft),course:literal(true),selectedTime:literal(true),singularImmediate:literal(false),temporalFringe:literal(false)},selectedInputs:"both",
  realize:(_f,a,t)=>{const span=courseLength(t.value);return bind(a.value,a.value.standingTime?selectedUnion(a.value.standingTime,span):span);}}),
 deriveBinary({id:"time.open-action-postposed",left:actionSlots,right:openPostposedTime,out:actionSlots,
  leftRequires:availableStandingTime,assign:{...forwardSlots(fromLeft),...roleEquations(fromRight),temporalFringe:fromRight("sourceClosed"),singularImmediate:fromRight("singularImmediate"),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>bind(a.value,t.value)}),
 // A right complement closed the first Time constituent but not the owner's
 // orthogonal temporal roles. Each later operand must be admitted by the
 // same physical disjoint-slot relation, never inferred from chosen payloads.
 deriveBinary({id:"time.refine-exposed-owner",left:actionSlots,right:openPostposedTime,out:actionSlots,
  leftRequires:[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedTime"),true),is(slot(actionSlots,"temporalFringe"),true)],
  compatibleOperandsOf:independentTimeSlots,assign:{...forwardSlots(fromLeft),...roleEquations(k=>k==="immediate"?literal(false):finiteMeet(k,k,true,false)),singularImmediate:literal(false),temporalFringe:literal(false),selectedTime:literal(true)},
  selectedInputs:"both",realize:(_f,a,t)=>bind(a.value,selectedUnion(a.value.standingTime!,t.value))}),
 ...frontedOwnerTime({port:actionSlots,layout:actionLayout,eligible:availableStandingTime,source:forwardSlots,
   filled:(side,singularImmediate,roles)=>({...forwardSlots(side),...roleEquations(roles),temporalFringe:literal(false),singularImmediate,selectedTime:literal(true)}),joined:bind,
   ids:["time.action-left-fringe","time.open-action-fronted","time.action-selects-left-roles","time.action-complementary-right-roles"]})
];
