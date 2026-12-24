import {is} from "../../kernel";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromRight,fromLeft,lexRead,lexicalVocabulary,oneOf,slot,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {baseLanguageTag} from "../../../localization";
import {getInstructionActionLocaleAdapter} from "../../../instruction-locale-providers";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import type {InstructionObjectDeterminer} from "../../../instruction-action-locale-adapter";
import type {Token} from "../../../parser-state";
import {lexInput as spell} from "#stock/spellings";
import {quantityExtent} from "../quantity/number-ports";
import type {LocalNominal,Source} from "../action/terms";
type Mod={source:Source;locale:string;value:InstructionObjectDeterminer};
type Row={surface:string;words:string[];locale:string;value:InstructionObjectDeterminer;order:"before"|"after"};
/** Only the finite registered marker and its original adjoining noun count
 * as a reference. No unbound modifier is itself the name of a drug. */
const orderLayout={order:oneOf("before","after")};
export const referenceMarker=boundedPort<{order:"before"|"after"},Mod>("nominal.reference-marker",orderLayout);
// Only this selector is needed after modification. Dosage, Route, anatomical
// address and the identity of a previous product are never supplied by a marker.
const role={kind:oneOf("product","liquid-product","presentation","recipient","receptacle")};
export const referenceable=boundedPort<{kind:"product"|"liquid-product"|"presentation"|"recipient"|"receptacle"},LocalNominal>("nominal.referenceable",role);
export const qualifiedReference=boundedPort<{kind:"product"|"liquid-product"|"presentation"|"recipient"|"receptacle"},LocalNominal>("nominal.qualified-reference",role);
export function originalReferenceMarkers(locale:string){
 const a=getInstructionActionLocaleAdapter(locale),rows:Row[]=[];
 if(a?.locale===(baseLanguageTag(locale)??locale))for(const m of a.objectReferenceForms??[]){
   const words=spell(m.surface).map(t=>t.lower);if(words.length)rows.push({...m,locale:m.locale??a.locale,words});}
 const table=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const original=boundedPort<{order:"before"|"after"},Mod>("nominal.original-reference-marker",orderLayout,
  declaredLexical<typeof table,{order:"before"|"after"},Source,Mod>(table,{order:lexRead("row","order")},
   {realize:({match,source})=>({source,locale:match.row.locale,value:match.row.value})},{source:"occurrence",
    spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
 return {lexicalPorts:[original],phraseRules:[deriveUnary({id:"nominal.select-reference-marker",input:original,out:referenceMarker,assign:{order:fromLeft("order")},selectedInputs:"left",realize:(_f,m)=>m.value}),
  deriveBinary({id:"nominal.preposed-reference",left:referenceMarker,right:referenceable,out:qualifiedReference,leftRequires:[is(slot(referenceMarker,"order"),"before")],
   assign:{kind:fromRight("kind")},selectedInputs:"both",realize:(_f,d,n)=>qualifyReference(d.value,n.value,true)}),
  deriveBinary({id:"nominal.postposed-reference",left:referenceable,right:referenceMarker,out:qualifiedReference,rightRequires:[is(slot(referenceMarker,"order"),"after")],
   assign:{kind:fromLeft("kind")},selectedInputs:"both",realize:(_f,n,d)=>qualifyReference(d.value,n.value,false)})]};
}
export function qualifyReference<T extends LocalNominal>(m:Mod,n:T,before:boolean):T{
 const source=before?quantityExtent(m.source,n.source.last,"qualified-reference"):quantityExtent(n.source,m.source.last,"qualified-reference");
 const arg:PresentationArgument={...n.argument,span:source.range,text:source.text,
  [argumentPresentation]:{kind:"object-determiner",determiner:m.value,base:n.argument,source:{locale:m.locale,text:source.text},normalize:true}};
 return {...n,source,argument:arg};
}
