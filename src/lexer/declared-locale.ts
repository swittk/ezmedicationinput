import {isDoseFormPresentationUnit} from "../unit-lexicon";
import {LexKind,type LexToken} from "./token-types";
import type {MedicationDateLexicon} from "../date-interpretation";
import type {MedicationLexerLocalePack,MonthlyCalendarLexicon,TreatmentCycleLexicon,PeriodMultiplierTerm} from "./locale";
import {measuredUnitDimension} from "../utils/units";
/** Declared, per-original-token lexical input. A pack cannot introduce,
 * delete, regroup or scan through medication directions from this interface.
 * Longer lexemes and grammatical constructions belong to the checked registry. */
export type LanguageLexeme=
 | {readonly form:string;readonly lexeme:string}
 | {readonly form:string;readonly number:number}
 | {readonly form:string;readonly unit:string;readonly visitClassifier?:boolean};
export interface DeclaredMedicationLexicon {
 /** Physical word segmentation is selected from audited host algorithms, not a pack callback. */
 readonly tokenization?:"surface-words"|"intl-words";
 readonly nonclinicalClosings?:readonly string[];
 readonly words?:readonly LanguageLexeme[];
 readonly relativeCivilDates?:import("../date-interpretation").RelativeCivilDateLexicon;
 readonly months?:MedicationDateLexicon["months"];
 readonly dateGovernors?:MedicationDateLexicon["governors"];
 readonly namedDateLayouts?:MedicationDateLexicon["namedLayouts"];
 readonly calendars?:readonly string[];
 readonly clockSuffixSequences?:readonly (readonly string[])[];
 readonly monthlyCalendar?:MonthlyCalendarLexicon;
 readonly treatmentCycle?:TreatmentCycleLexicon;
 readonly relativeCourseGovernors?:MedicationLexerLocalePack["relativeCourseGovernors"];
 readonly periodMultipliers?:readonly PeriodMultiplierTerm[];
 /** The caller may explicitly override this civil numeric ordering per parse. */
 readonly dateOrder?:import("../types").MedicationDateOrder;
}
export function declaredLocaleLexer(locale:string,declaration:DeclaredMedicationLexicon):MedicationLexerLocalePack {
 // Independent intrinsic roles can coexist on one spelling. Conflicting
 // values for the same single-valued lexical role belong in a finite
 // alternative vocabulary with its own grammatical context, not last-wins.
 interface Word {lexeme?:string;number?:number;unit?:string;visitClassifier?:boolean}
 const words=new Map<string,Word>();
 for(const entry of declaration.words??[]){
   const key=entry.form.toLowerCase();let w=words.get(key);
   if(!w)words.set(key,w={});
   if("number" in entry){
    if(!Number.isFinite(entry.number)||w.number!==undefined&&w.number!==entry.number)throw TypeError("A single intrinsic lexical number is required for "+key);
    w.number=entry.number;
   }else if("unit" in entry){
    const visit=entry.visitClassifier===true;
    if(w.unit!==undefined&&(w.unit!==entry.unit||w.visitClassifier!==visit))throw TypeError("Ambiguous intrinsic unit for "+key);
    w.unit=entry.unit;w.visitClassifier=visit;
   }else{
    if(w.lexeme!==undefined&&w.lexeme!==entry.lexeme)throw TypeError("Ambiguous intrinsic lexical normalization for "+key);
    w.lexeme=entry.lexeme;
   }
 }
 const dateLexicon={months:declaration.months,governors:declaration.dateGovernors,namedLayouts:declaration.namedDateLayouts};
 // Reading is linear in original tokens and their spelling; no callback from
 // the pack is invoked. Each lookup changes only the meaning of that token.
 return {locale,relativeCivilDates:declaration.relativeCivilDates,nonclinicalClosings:declaration.nonclinicalClosings,dateOrder:declaration.dateOrder,clockSuffixSequences:declaration.clockSuffixSequences,monthlyCalendar:declaration.monthlyCalendar,periodMultipliers:declaration.periodMultipliers,treatmentCycle:declaration.treatmentCycle,relativeCourseGovernors:declaration.relativeCourseGovernors,defaultCalendars:declaration.calendars?.slice(),dateLexicon,
  apply(tokens){const result=new Array<LexToken>(tokens.length);
   for(let i=0;i<tokens.length;i++){const t=tokens[i],row=words.get(t.lower),x={...t,index:i};result[i]=x;if(!row)continue;
    if(row.lexeme!==undefined)x.canonical=row.lexeme;
    if(row.number!==undefined){x.kind=LexKind.Number;x.value=row.number;}
    if(row.unit!==undefined)x.originalDoseUnit={unit:row.unit,start:x.sourceStart,end:x.sourceEnd,dimension:measuredUnitDimension(row.unit),presentation:isDoseFormPresentationUnit(row.unit),visitClassifier:row.visitClassifier===true};
   }
   return result;
  }
 };
}
