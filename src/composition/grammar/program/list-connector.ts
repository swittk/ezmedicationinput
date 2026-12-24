import {boundedPort,deriveUnary,fromLeft,literal,oneOf,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {ControlMarker} from "../../domain";
import {connectivePort} from "./markers";
import {punctuationPort} from "./terminal";
/** The same overt AND/OR or original list comma may coordinate different
 * kinds of grammatical daughters. The comma's final scope stays deferred. */
export const listConnector=boundedPort<{op:string},ControlMarker>("time.original-list-connector",{op:oneOf("and","or","then")});
export const listConnectorRules=[deriveUnary({id:"time.list-marker",input:connectivePort,out:listConnector,requires:[isOneOf(slot(connectivePort,"kind"),"and","or")],
   assign:{op:fromLeft("kind")},selectedInputs:"left",realize:(_f,m)=>m.value}),
  deriveUnary({id:"time.list-comma",input:punctuationPort,out:listConnector,requires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{op:literal("and")},selectedInputs:"left",realize:(_f,m)=>({kind:"and" as const,listDelimiter:true as const,sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd},key:[m.value]})})];
