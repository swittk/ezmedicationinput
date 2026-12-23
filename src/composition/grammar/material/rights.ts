import {RouteCode,type MedicationInstructionActionDefinition} from "../../../types";
import type {MaterialState} from "../action/certified-ports";
/** Intrinsic valence only: ingestion or disposal can take a substance itself;
 * an oral administration or a procedure with a real material argument can
 * take a governed companion. This does not license an amount or a new dose. */
export function materialRights(d:MedicationInstructionActionDefinition,surface:string):MaterialState{
 if(d.argumentParserConfig?.incorporatedMaterialAlias?.toLowerCase()===surface.toLowerCase())return "incorporated";
 if(d.semanticClass==="ingest"||d.semanticClass==="discard")return "direct-or-governed";
 if(d.verbRouteHint===RouteCode["Oral route"]||d.argumentParser==="site-relation"||d.argumentParser==="mix-substance"||
    d.argumentParser==="amount-material-destination"||d.argumentParser==="object-amount-material")return "governed";
 return "none";
}
