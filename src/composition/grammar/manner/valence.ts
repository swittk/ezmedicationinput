import type {MedicationInstructionActionDefinition} from "../../../types";
/** Only the original finite head's registered method-bound concepts can
 * discharge this slot. Alias spellings and edits to Method are not licenses. */
export const containerManners="original-container-manner";
export const methodMannerClass=(d:MedicationInstructionActionDefinition)=>d.methodBoundMannerConcepts?.length?
 JSON.stringify([...new Set(d.methodBoundMannerConcepts)].sort()):d.argumentParser==="container-activity"?containerManners:"";
