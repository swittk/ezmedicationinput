import {deriveBinary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,type RegisteredRule} from "../../kernel";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {standingTime} from "./intersection";
import type {ClinicalAction} from "../action/terms";
import type {TimeValue} from "./values";

/** A head selects one standing schedule without sealing its other valences.
 * Exposure is intrinsic and the slot never reopens. The final original frame
 * (with its selected Amount, Site etc.) owns the schedule at publication. */
const available=[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedTime"),false)];
function bind(a:ClinicalAction,t:TimeValue):ClinicalAction{return {...a,standingTime:t};}
export const openActionTimeRules:readonly RegisteredRule[]=[
 deriveBinary({id:"time.open-action-postposed",left:actionSlots,right:standingTime,out:actionSlots,
  leftRequires:available,assign:{...forwardSlots(fromLeft),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>bind(a.value,t.value)}),
 deriveBinary({id:"time.open-action-fronted",left:standingTime,right:actionSlots,out:actionSlots,
  rightRequires:available,assign:{...forwardSlots(fromRight),selectedTime:literal(true)},selectedInputs:"both",realize:(_f,t,a)=>bind(a.value,t.value)})
];