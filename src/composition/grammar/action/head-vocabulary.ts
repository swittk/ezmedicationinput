import {boundedPort,deriveUnary,lexicalVocabulary,mappedLexical,tokenText} from "../../bounded";
import {originalMatch,sourceOccurrence} from "../../original-source";
import type {Lexeme} from "../../kernel";
import type {CompositionSourceContext} from "../../source-context";
import {bareInstructionActionVocabulary,normalizeActionSurface} from "../../../instruction-action-terminology";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import type {MedicationInstructionActionDefinition,ParseOptions} from "../../../types";
import {headLayout,lexicalMeasuredHead,type HeadFacet} from "./certified-ports";
import {forwardHead} from "./slot-projection";
import {headFromOriginal} from "./head-source";
import {witnessedHead} from "./head-facet";
import type {LexicalHead,Source} from "./terms";

interface HeadRow {readonly surface:string;readonly definition:MedicationInstructionActionDefinition;readonly words:readonly string[]}
/** Direct and canonical views of the one registered vocabulary. No parser
 * look-around: a row licenses just its finite source extent and original
 * intrinsic valence, not the object, guard or any downstream recipient. */
export function actionHeadVocabulary(options?:ParseOptions) {
 const authored:HeadRow[]=[],normalized:HeadRow[]=[];
 const catalog=options?.instructionActionMap?{instructionActionMap:options.instructionActionMap}:undefined;
 for(const row of bareInstructionActionVocabulary(options)){
   const words=lexInput(row.surface,catalog).map(t=>t.lower);
   if(words.length&&words.every(Boolean))authored.push({...row,words});
   const terms=row.surface.split(" ");if(terms.length&&terms.every(Boolean))normalized.push({...row,words:terms});
 }
 const make=(rows:HeadRow[],keys:readonly (keyof Token & string)[],authority:"authored"|"normalized")=>{
   const table=lexicalVocabulary<HeadRow,Token>(rows,r=>r.words,keys);
   const port=boundedPort<HeadFacet,LexicalHead>("action.vocabulary."+authority,headLayout,
     mappedLexical(table,(m,_ctx:CompositionSourceContext,source:Source)=>{
       const row=m.row,head=headFromOriginal(row.definition,source,row.surface,m.end-m.start,authority);
       return {facet:witnessedHead(head),value:head,preference:(authority==="authored"?"0:":"1:")+row.definition.code};
     },{accept:(m,_c,s:Source)=> (normalizeActionSurface(s.text)===m.row.surface)===(authority==="authored")}));
   return {port,table,authority};
 };
 const sources=[make(authored,tokenText<Token>("lower"),"authored"),make(normalized,tokenText<Token>("canonical","lower"),"normalized")];
 return {ports:sources.map(x=>x.port),
   rules:sources.map(({port:input})=>deriveUnary({id:"action.original-head/"+input.id,input,out:lexicalMeasuredHead,
     assign:forwardHead(),realize:(_f,h)=>h.value})),
   emit(ctx:CompositionSourceContext,i:number,out:Lexeme<any>[]){
    for(const {port,table,authority} of sources)for(const m of table.at(ctx.tokens,i)){
      if(m.end>ctx.limit)continue;
      const source=sourceOccurrence(ctx,"action-vocabulary",i,m.end);
      // Authored token incidence may ignore a space in a compact locale
      // spelling; only its exact registered surface is that lexical reading.
      const direct=normalizeActionSurface(source.text)===m.row.surface;
      if(authority==="authored"?!direct:direct)continue;
      out.push(originalMatch(ctx,port,m,source));
    }
   }
 };
}
