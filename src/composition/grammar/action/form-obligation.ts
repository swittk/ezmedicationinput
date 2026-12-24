import {boundedPort,deriveBinary,oneOf,slot,literal} from "../../bounded";
import {is} from "../../kernel";
import type {ControlMarker} from "../../domain";
import {listConnector} from "../program/list-connector";
import {magnitude,type NumberValue} from "../quantity/number-ports";
import {originalMeridiemClock} from "../temporal/clock-meridiem";
/** A real list marker selects an overt positive magnitude. Its endpoint
 * cannot split a complete written clock. A dosage-form obligation is not
 * satisfied unless the nominal goes on to acquire its own actual visit. */
export const formOnset=boundedPort<{conjunctive:boolean},{n:NumberValue;marker:ControlMarker;start:number}>("coordinate.original-form-onset",{conjunctive:oneOf(false,true)});
export const originalFormOnsets=(["and","or"] as const).map(op=>deriveBinary({id:"coordinate.mark-open-form/"+op,left:listConnector,right:magnitude,out:formOnset,scopes:[originalMeridiemClock],
 leftRequires:[is(slot(listConnector,"op"),op)],rightRequires:[is(slot(magnitude,"positive"),true)],assign:{conjunctive:literal(op==="and")},selectedInputs:"both",realize:(_f,c,n)=>({marker:c.value,n:n.value,start:n.start})}));
