import {lexicalActionHeadsAt,sourceOf} from "./head-source";
import { AdviceArgumentRole } from "../../../types";
import { ROUTE_TEXT } from "../../../maps";
import {BODY_SITE_SOURCE_LEAD_PREFIXES} from "../../../body-site-context-terminology";
import {anatomicalNominalsAt} from "../anatomy/nominal";
import { medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept, argumentFromConceptDefinition } from "../../../instruction-concept-terminology";
import { resolveActionRelationSurfaceCandidates } from "../../../relation-terminology";
import { getRouteMeaning } from "../../../lexer/meaning";
import {quantityNominalsAt} from "./quantity-source";
import { DOSE_PARTITIVE_CONNECTORS, INSTRUCTION_NOMINAL_ARTICLES, isPerDoseMarker, normalizeTokenLower } from "../../../hpsg/lexical-classes";
import type { CompositionSourceContext } from "../../source-context";
import {lexeme,type Lexeme} from "../../kernel";
import { headPort, nominalPort, governorPort, perDosePort, partitivePort, articlePort, routePort, type LocalNominal } from "./terms";

/** Input boundary: every positive reading of each registered surface at
 * a given position. No chart, prior Action frame, previous article list,
 * downstream guard, sequence or selected clinical owner is consulted. */
export function actionLexicalReceipts(ctx:CompositionSourceContext) {
  const out:Lexeme<any>[]=[];
  const {tokens,options,limit}=ctx;
  const src=sourceOf(ctx);
  for(let i=0;i<limit;i++){
    const token=tokens[i],lower=normalizeTokenLower(token),raw=token.original;
    lexicalActionHeadsAt(ctx,i,src,(start,end,value)=>out.push(lexeme(headPort,start,end,value,value.source)));
    quantityNominalsAt(ctx,i,src,(start,end,n)=>out.push(lexeme(nominalPort,start,end,n,n.source)));
    const cn=Math.max(medicationInstructionConceptSpanLimit(lower,options),medicationInstructionConceptSpanLimit(raw.toLowerCase(),options));
    let spelling="",conceptComplete=true;
    for(let n=1;n<=cn&&i+n<=limit;n++){
      const part=normalizeTokenLower(tokens[i+n-1]);conceptComplete &&= !!part;
      spelling+=(n===1?"":" ")+part;
      const source=src("instruction-concept-vocabulary",i,i+n);
      const defs=new Set([resolveMedicationInstructionConcept(source.text,options)]);
      if(conceptComplete)defs.add(resolveMedicationInstructionConcept(spelling,options));
      for(const def of defs)if(def){
        const argument={...argumentFromConceptDefinition(def,source.text),span:source.range};
        out.push(lexeme<LocalNominal>(nominalPort,i,i+n,{source,argument},source));
      }
    }
    anatomicalNominalsAt(ctx,i,src,out);
    const source=src("lexical-function",i,i+1);
    if(isPerDoseMarker(lower))out.push(lexeme(perDosePort,i,i+1,source,source));
    if(DOSE_PARTITIVE_CONNECTORS.has(lower))out.push(lexeme(partitivePort,i,i+1,source,source));
    if(INSTRUCTION_NOMINAL_ARTICLES.has(lower))out.push(lexeme(articlePort,i,i+1,source,source));
    else if(BODY_SITE_SOURCE_LEAD_PREFIXES.indexOf(lower)>=0) out.push(lexeme(articlePort,i,i+1,{...source,requiresAnatomy:true as const},source));
    for(const relation of resolveActionRelationSurfaceCandidates(lower))
      out.push(lexeme(governorPort,i,i+1,{source,relation},source));
    const route=getRouteMeaning(token),code=options?.routeMap?.[raw]??options?.routeMap?.[lower]??route?.code;
    if(code)out.push(lexeme(routePort,i,i+1,{source,route:{code,text:route?.text??ROUTE_TEXT[code],sourceRange:source.range}},source));
  }
  return out;
}
