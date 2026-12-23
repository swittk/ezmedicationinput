import {LexKind,type LexToken} from "./token-types";
import type {MedicationDateLexicon} from "../date-interpretation";
import type {MedicationLexerLocalePack} from "./locale";
import {clinicalQuantityDimension} from "../utils/units";
/** Declared, per-original-token lexical input. A pack cannot introduce,
 * delete, regroup or scan through medication directions from this interface.
 * Longer lexemes and grammatical constructions belong to the checked registry. */
export type LanguageLexeme=
 | {readonly form:string;readonly lexeme:string}
 | {readonly form:string;readonly number:number}
 | {readonly form:string;readonly unit:string};
export interface DeclaredMedicationLexicon {
 readonly words?:readonly LanguageLexeme[];
 readonly months?:MedicationDateLexicon["months"];
 readonly dateGovernors?:readonly {readonly relation:import("../date-interpretation").MedicationDateRelation;readonly surface:string}[];
 readonly namedDateLayouts?:readonly (readonly ("day"|"month"|"year"|{readonly literal:string})[])[];
 readonly calendars?:readonly string[];
}
export function declaredLocaleLexer(locale:string,declaration:DeclaredMedicationLexicon):MedicationLexerLocalePack {
 const words=new Map<string,LanguageLexeme>();
 for(const entry of declaration.words??[]){
   if("number" in entry&&!Number.isFinite(entry.number))throw TypeError("A finite original lexical number is required");
   words.set(entry.form.toLowerCase(),entry);
 }
 const dateLexicon={months:declaration.months,governors:declaration.dateGovernors,namedLayouts:declaration.namedDateLayouts};
 // Reading is linear in original tokens and their spelling; no callback from
 // the pack is invoked. Each lookup changes only the meaning of that token.
 return {locale,defaultCalendars:declaration.calendars?.slice(),dateLexicon,
  apply(tokens){const result=new Array<LexToken>(tokens.length);
   for(let i=0;i<tokens.length;i++){const t=tokens[i],row=words.get(t.lower),x={...t,index:i};result[i]=x;if(!row)continue;
    if("lexeme" in row)x.canonical=row.lexeme;
    else if("number" in row){x.kind=LexKind.Number;x.value=row.number;}
    else x.originalDoseUnit={unit:row.unit,start:x.sourceStart,end:x.sourceEnd,dimension:clinicalQuantityDimension(row.unit),visitClassifier:false};
   }
   return result;
  }
 };
}
