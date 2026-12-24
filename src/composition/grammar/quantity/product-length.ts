import {boundedPort,declaredLexical,lexicalVocabulary,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {COMPOUND_DOSE_UNITS,INSTRUCTION_QUANTITY_UNIT_LABELS} from "../../../hpsg/lexical-classes";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {ParseOptions} from "../../../types";
import type {Source} from "../action/terms";
import type {Unit} from "./unit";

/** The registered bare length and its local presentation have the same
 * product-dependent reading. No right lookahead and no free dosage unit. */
export function contextualLengthWord(config:ParseOptions["unitMap"]){
 const rows:{surface:string;words:string[];unit:string}[]=[],seen=new Set<string>();
 const add=(surface:string,unit:string)=>{
  const key=surface.toLowerCase();if(!key||seen.has(key)||config?.[key]&&config[key]!==unit)return;
  seen.add(key);const words=lexVocabulary(surface).map(x=>x.lower);if(words.length)rows.push({surface,words,unit});
 };
 for(const row of COMPOUND_DOSE_UNITS)if(row.requiresProductContext&&!row.tails.length){
  add(row.head,row.unit);
  const labels=INSTRUCTION_QUANTITY_UNIT_LABELS.get(row.unit)?.locales;
  for(const tag in labels){add(labels[tag].one,row.unit);add(labels[tag].other,row.unit);}
 }
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 return boundedPort<{},Unit>("quantity.original-product-length",{},declaredLexical<typeof t,{},Source,Unit>(t,{},
  {realize:({match,source})=>({source,unit:match.row.unit,range:source.range,last:source.last})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
}
