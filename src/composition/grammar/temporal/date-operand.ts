import {boundedPort,declaredLexical,oneOf,lexRead} from "../../bounded";
import {originalTokenTuple} from "../../vocabulary";
import type {Source} from "../action/terms";
import type {Token} from "../../../parser-state";
import {dateLexicalFeatures,type resolveOriginalDateLiteral} from "../../../date-interpretation";
type DateReading=NonNullable<ReturnType<typeof resolveOriginalDateLiteral>>;
export type DateValue={readonly row:DateReading;readonly source:Source};
const tuple=[["compact date"],["month or day","day or month"],["day or month","month or day","year"],["month","day",",","year"],["numeric part","separator","numeric part","separator","numeric part"]];
export const date=boundedPort<{free:boolean},DateValue>("calendar.original-date",{free:oneOf(false,true)});
const originalDatePort=(parts:readonly string[],key:string)=>boundedPort<{free:boolean},DateValue>("calendar.literal/"+key,{free:oneOf(false,true)},
 declaredLexical(originalTokenTuple<Token,DateReading>(parts,"originalCalendar",key),{free:lexRead("row","free")},
 {realize:({match,source})=>({row:match.row,source:source as Source})},{source:"occurrence"}));
const stockOperands=tuple.map(parts=>originalDatePort(parts,String(parts.length)));

/** Dates may have shorter, legitimate readings. All consumers refer to the
 * same original registered operand identities (including caller layouts);
 * a complete lexical date cannot donate its year to a second prescription. */
const operandsByLexicon=new WeakMap<ReturnType<typeof dateLexicalFeatures>,typeof stockOperands>();
export function originalDateOperands(locale:string){
 const lexicon=dateLexicalFeatures(locale),layouts=lexicon.namedLayouts;
 if(!layouts.length)return stockOperands;
 let all=operandsByLexicon.get(lexicon);
 if(!all){all=[...stockOperands,...layouts.map((parts,i)=>originalDatePort(parts.map(p=>typeof p==="string"?p:p.literal),"layout"+i))];operandsByLexicon.set(lexicon,all);}
 return all;
}
