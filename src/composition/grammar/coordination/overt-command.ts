import {boundedPort,deriveBinary,slot} from "../../bounded";
import {is} from "../../kernel";
import {lexicalMeasuredHead} from "../action/certified-ports";
import {connectivePort} from "../program/markers";
import {clinicalSourceRegion} from "../program/source-region";
// A selected operator immediately followed by a genuine, medication-licensed
// original head can provide local exterior evidence. Only normal clinical
// composition can supply its recipient, complete an arm or authorize a dose.
export const overtNextMedicationPort=boundedPort<{},undefined>("coordinate.overt-next-medication",{});
export const overtNextMedication=deriveBinary({id:"coordinate.overt-medication-boundary",left:connectivePort,right:lexicalMeasuredHead,out:overtNextMedicationPort,
 rightRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],assign:{},selectedInputs:"none",realize:()=>undefined});
export const overtCommandRegion=clinicalSourceRegion.withEnds(overtNextMedicationPort);
