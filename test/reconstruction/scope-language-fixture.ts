import type {MedicationLanguagePack} from "../../src";
export const locale="qmk";
export const negative="naka ve teku du pilu at 08:00. teku un pilu at noon.";
export const bare:MedicationLanguagePack={locale,lexicon:{tokenization:"surface-words",words:[{form:"teku",lexeme:"take"},{form:"du",number:2},{form:"un",number:1},{form:"pilu",unit:"tab"}]},rendering:{words:[{field:"method",forms:[{system:"http://snomed.info/sct",code:"738990001",text:"teku"}]},{field:"quantity",digits:true},{field:"unit",forms:{tab:{one:"pilu",other:"pilu"}}}]}};
export const installed={...bare,prohibitions:[{surface:"naka ve"}],indicationLeads:[{surface:"ava mor",kind:"plain" as const,standalone:true},{surface:"tem",kind:"onset" as const}]};
