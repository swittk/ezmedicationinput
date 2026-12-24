import {originalDateOperands} from "../temporal/date-operand";
import {medicationPresentationUnits} from "../../../unit-lexicon";
import {actionSlots,completedOrdinaryAmount} from "./certified-ports";
import {boundedPort,deriveBinary,oneOf,slot,literal} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {ControlMarker} from "../../domain";
import {punctuatedSuccessor} from "../coordination/overt-command";
import {originalSuccessor} from "../program/markers";
import {listConnector} from "../program/list-connector";
import {magnitude,type NumberValue} from "../quantity/number-ports";
import {originalMeridiemClock} from "../temporal/clock-meridiem";
/** An original list marker or overt successor selects a positive magnitude. Its endpoint
 * cannot split a complete written clock. A dosage-form obligation is not
 * satisfied unless the nominal goes on to acquire its own actual visit. */
export type FormConnection="and"|"or"|"then";
export const formConnection=oneOf("and","or","then");
export const formOnset=boundedPort<{connection:FormConnection},{n:NumberValue;marker:ControlMarker;start:number}>("coordinate.original-form-onset",{connection:formConnection});
export const originalFormOnsets=(locale:string)=>{
 const evidence={scopes:[originalMeridiemClock],indivisibleAtSplit:originalDateOperands(locale),right:magnitude,out:formOnset,rightRequires:[is(slot(magnitude,"positive"),true)],selectedInputs:"both" as const,
  realize:(_f:unknown,c:{value:ControlMarker},n:{value:NumberValue;start:number})=>({marker:c.value,n:n.value,start:n.start})};
 return [...(["and","or"] as const).map(op=>deriveBinary({id:"coordinate.mark-open-form/"+op,...evidence,left:listConnector,
  leftRequires:[is(slot(listConnector,"op"),op)],assign:{connection:literal(op)}})),
  deriveBinary({id:"phase.mark-open-form",...evidence,left:originalSuccessor,assign:{connection:literal("then")}}),
  deriveBinary({id:"phase.mark-comma-open-form",...evidence,left:punctuatedSuccessor,leftRequires:[is(slot(punctuatedSuccessor,"punctuation"),"comma")],assign:{connection:literal("then")}})];
};

/** Only this original positive ordinary presentation offers an unexpressed
 * form. Its ordinary Time and Route may be present; restrictions, named
 * products and separately selected anatomy are not default referents. */
export const suppliesOriginalDoseForm=[...completedOrdinaryAmount,isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),
 is(slot(actionSlots,"selectedSite"),false),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedGuard"),false),is(slot(actionSlots,"medicationTheme"),"empty"),
 isOneOf(slot(actionSlots,"prescribedUnit"),...medicationPresentationUnits)];
