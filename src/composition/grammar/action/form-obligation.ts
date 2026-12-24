import {originalDateOperands} from "../temporal/date-operand";
import {medicationPresentationUnits} from "../../../unit-lexicon";
import {actionSlots,completedOrdinaryAmount} from "./certified-ports";
import {boundedPort,deriveBinary,oneOf,slot,literal} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {ControlMarker} from "../../domain";
import {listConnector} from "../program/list-connector";
import {magnitude,type NumberValue} from "../quantity/number-ports";
import {originalMeridiemClock} from "../temporal/clock-meridiem";
/** A real list marker selects an overt positive magnitude. Its endpoint
 * cannot split a complete written clock. A dosage-form obligation is not
 * satisfied unless the nominal goes on to acquire its own actual visit. */
export const formOnset=boundedPort<{conjunctive:boolean},{n:NumberValue;marker:ControlMarker;start:number}>("coordinate.original-form-onset",{conjunctive:oneOf(false,true)});
export const originalFormOnsets=(locale:string)=>(["and","or"] as const).map(op=>deriveBinary({id:"coordinate.mark-open-form/"+op,left:listConnector,right:magnitude,out:formOnset,scopes:[originalMeridiemClock],indivisibleAtSplit:originalDateOperands(locale),
 leftRequires:[is(slot(listConnector,"op"),op)],rightRequires:[is(slot(magnitude,"positive"),true)],assign:{conjunctive:literal(op==="and")},selectedInputs:"both",realize:(_f,c,n)=>({marker:c.value,n:n.value,start:n.start})}));

/** Only this original positive ordinary presentation offers an unexpressed
 * form. Its ordinary Time and Route may be present; restrictions, named
 * products and separately selected anatomy are not default referents. */
export const suppliesOriginalDoseForm=[...completedOrdinaryAmount,isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),
 is(slot(actionSlots,"selectedSite"),false),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"medicationTheme"),"empty"),
 isOneOf(slot(actionSlots,"prescribedUnit"),...medicationPresentationUnits)];
