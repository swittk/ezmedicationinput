import {CLINICAL_RATE_ADMINISTRATION_HEADS} from "../../../hpsg/lexical-classes";
import {getMedicationInstructionAction} from "../../../instruction-action-terminology";
import {methodRouteEntries,methodRoutes} from "./route-sense";
import {requiresComplement} from "../../kernel";
import {boundedPort,declaredLexical,deriveUnary,lexicalVocabulary,lexRead,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import type {LexicalFields} from "../../lexical-equations";
import {ACTION_WORD_SEPARATORS,bareInstructionActionVocabulary,instructionActivityVocabulary,isMedicationInstructionActivityOnlyAlias,configuredInstructionActionSurfaces} from "../../../instruction-action-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {MedicationInstructionActionDefinition,ParseOptions} from "../../../types";
import {headLayout,lexicalMeasuredHead,type HeadFacet} from "./certified-ports";
import {forwardHead} from "./slot-projection";
import {headFromOriginal} from "./head-source";
import {witnessedHead} from "./head-facet";
import type {LexicalHead,Source} from "./terms";

type OriginalRow={readonly surface:string;readonly definition:MedicationInstructionActionDefinition;readonly activityForm?:true};
interface HeadRow extends OriginalRow {readonly words:readonly string[];readonly intrinsic:Omit<HeadFacet,"owner">;readonly preference:string}
type Authority="authored"|"normalized";

/** The dictionary entry has its own actual spelling and intrinsic lexical
 * valence. Evaluate the shared registered head definition at installation,
 * never when scanning a patient's source. Neither a catalog occurrence nor
 * a clinical frame escapes the dictionary into an active chart key. */
function intrinsicRow(row:OriginalRow,tokens:readonly Token[]):HeadRow["intrinsic"]{
 const source:Source={first:tokens[0],last:tokens[tokens.length-1],input:row.surface,
  range:{start:0,end:row.surface.length},text:row.surface,provider:"registered-action-alias"};
 const {owner,...intrinsic}=witnessedHead(headFromOriginal(row.definition,source,row.surface,tokens.length,"authored",row.activityForm));
 return Object.freeze(intrinsic);
}
function fields(){
 const projections={} as {-readonly [K in keyof HeadFacet]:LexicalFields<HeadFacet>[K]};
 for(const key of Object.keys(headLayout) as (keyof HeadFacet)[])
  projections[key]=key==="owner"?lexRead("source"):lexRead("row","intrinsic",key);
 return projections;
}
/** Exact and canonical views of one installed provider. Recognition reads
 * finite dictionary slots, the authoritative original spelling, and a source
 * occurrence only. A clinical frame/amount is never created for a loser. */
export function actionHeadVocabulary(options?:ParseOptions) {
 const senses=methodRouteEntries(options),routes=methodRoutes(senses);
 const authored:HeadRow[]=[],normalized:HeadRow[]=[];
 const catalog=options?.instructionActionMap?{instructionActionMap:options.instructionActionMap}:undefined;
 function add(row:OriginalRow,dependent?:"route-dependent"|"flow-dependent"){

  const tokens=lexVocabulary(row.surface,catalog);if(!tokens.length)return;
  const base=intrinsicRow(row,tokens),intrinsic=dependent?{...base,use:dependent}:base,words=tokens.map(t=>t.lower);
  if(row.activityForm&&!intrinsic.verbalActivity)return;
  if(words.every(Boolean))authored.push({...row,words,intrinsic,preference:"0:"+row.definition.code});
  const terms=row.surface.split(" ");if(terms.length&&terms.every(Boolean))normalized.push({...row,words:terms,intrinsic,preference:"1:"+row.definition.code});
 }
 for(const h of senses.dependentHeads)add(h,"route-dependent");
 const ordinary=new Set<string>();
 const nominalOnly=new Set<string>();
 for(const row of bareInstructionActionVocabulary(options)){
  if(row.definition.argumentParserConfig?.directObjectCategory!=="operation")ordinary.add(row.surface);add(row);if(isMedicationInstructionActivityOnlyAlias(row.definition,row.surface))nominalOnly.add(row.surface+"\0"+row.definition.code);
 }
 const overridden=new Set(options?.instructionActionMap?configuredInstructionActionSurfaces(options.instructionActionMap):[]);
 // Specialized administration senses need an actual flow. An existing ordinary
 // or caller-provided lexical reading retains its own distinct valence.
 for(const [surface,id] of CLINICAL_RATE_ADMINISTRATION_HEADS){
  if(ordinary.has(surface)||overridden.has(surface))continue;
  const definition=getMedicationInstructionAction(id,options);
  if(definition?.definesDose&&definition.administrationMethod)add({surface,definition},"flow-dependent");
 }
 for(const row of instructionActivityVocabulary(options)){
  if(!nominalOnly.has(row.surface+"\0"+row.definition.code))add({...row,activityForm:true});
 }
 const make=(rows:HeadRow[],keys:readonly (keyof Token & string)[],authority:Authority)=>{
  const table=lexicalVocabulary<HeadRow,Token>(rows,r=>r.words,keys);
  const spelling=literalSpelling({text:["surface"],mode:"separated-words",caseFold:true,
    extraWordSeparators:ACTION_WORD_SEPARATORS,
    shadowedWords:authority==="normalized"&&options?.instructionActionMap?configuredInstructionActionSurfaces(options.instructionActionMap):undefined,
    comparison:authority==="authored"?"equal":"different"});
  const port=boundedPort<HeadFacet,LexicalHead>("action.vocabulary."+authority,headLayout,
   declaredLexical<typeof table,HeadFacet,Source,LexicalHead>(table,fields(),{realize:({match:m,source})=>
    headFromOriginal(m.row.definition,source,m.row.surface,m.end-m.start,authority,m.row.activityForm)},
    {source:"occurrence",spelling,preference:lexRead("row","preference")}));
  // A reference or stop has an outstanding medication owner. A physical
  // gap that never resolved it is not proof of an independent free sentence.
  requiresComplement(port,rows.filter(r=>r.intrinsic.use==="withholding"||r.intrinsic.use==="repeat"||r.definition.semanticClass==="stop"));
  return {port,table};
 };
 const sources=[make(authored,tokenText<Token>("lower"),"authored"),make(normalized,tokenText<Token>("canonical","lower"),"normalized")];
 return {originalHeads:sources.map(x=>x.port),ports:[...sources.map(x=>x.port),...routes.ports],rules:[...routes.rules,...sources.map(({port:input})=>deriveUnary({id:"action.original-head/"+input.id,input,out:lexicalMeasuredHead,
   assign:forwardHead(),selectedInputs:"left",realize:(_f,h)=>h.value}))]};
}
