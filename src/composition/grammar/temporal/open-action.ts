import {frontedOwnerTime} from "./fronted-owner";
import {deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,type RegisteredRule} from "../../kernel";
import {actionSlots,actionLayout} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {postposedTime} from "./intersection";
import type {ClinicalAction} from "../action/terms";
import type {TimeValue} from "./values";

/** A head selects one standing schedule without sealing its other valences.
 * Exposure is intrinsic and the slot never reopens. The final original frame
 * (with its selected Amount, Site etc.) owns the schedule at publication. */
export const availableStandingTime=[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedTime"),false)];
function bind(a:ClinicalAction,t:TimeValue):ClinicalAction{return {...a,standingTime:t};}
export const openActionTimeRules:readonly RegisteredRule[]=[
 deriveBinary({id:"time.open-action-postposed",left:actionSlots,right:postposedTime,out:actionSlots,
  leftRequires:availableStandingTime,assign:{...forwardSlots(fromLeft),singularImmediate:fromRight("singularImmediate"),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>bind(a.value,t.value)}),
 ...frontedOwnerTime({port:actionSlots,layout:actionLayout,eligible:availableStandingTime,source:forwardSlots,
   filled:(side,singularImmediate)=>({...forwardSlots(side),singularImmediate,selectedTime:literal(true)}),joined:bind,
   ids:["time.action-left-fringe","time.open-action-fronted","time.action-selects-left-roles","time.action-complementary-right-roles"]})
];
