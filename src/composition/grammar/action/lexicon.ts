import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../../../types";
import { DEFAULT_BODY_SITE_SNOMED, ROUTE_TEXT } from "../../../maps";
import { registeredBodySitePrefixes, resolveBodySiteLexemeMeaning } from "../../../body-site-grammar";
import { medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept, argumentFromConceptDefinition } from "../../../instruction-concept-terminology";
import { actionPhraseSpan, medicationInstructionActionCodings, medicationInstructionActionCoding, isMedicationInstructionActivityOnlyAlias,
  resolveMedicationInstructionAction, definitionCanRepresentPrimaryAdministration } from "../../../instruction-action-terminology";
import { resolveActionRelationSurfaceCandidates } from "../../../relation-terminology";
import { getRouteMeaning } from "../../../lexer/meaning";
import { registeredMethodFeature } from "../../../hpsg/method-lexicon";
import { registerActionLexicalValence, registerIntrinsicActionDirective } from "../../../hpsg/action-binding";
import { medicationAmountAt, plainClinicalNumberAt } from "../../../hpsg/quantity-lexicon";
import { INSTRUCTION_NOMINAL_ARTICLES, isPerDoseMarker, normalizeTokenLower } from "../../../hpsg/lexical-classes";
import type { CompositionSourceContext } from "../../source-context";
import { lexeme } from "../../kernel";
import { headPort, nominalPort, governorPort, perDosePort, articlePort, routePort, type Source, type LexicalHead, type LocalNominal } from "./terms";

/** Input boundary: every positive reading of each registered surface at
 * a given position. No chart, prior Action frame, previous article list,
 * downstream guard, sequence or selected clinical owner is consulted. */
export function actionLexicalReceipts(ctx:CompositionSourceContext) {
  const out=[];
  const {tokens,options,limit}=ctx, input=ctx.state.input;
  const src=(provider:string,i:number,j:number):Source=>{
    const first=tokens[i],last=tokens[j-1],range={start:first.sourceStart,end:last.sourceEnd};
    return Object.freeze({provider,first,last,range:Object.freeze(range),text:input.slice(range.start,range.end),input});
  };
  const qctx={tokens,options,limit};
  for(let i=0;i<limit;i++){
    const token=tokens[i],lower=normalizeTokenLower(token),raw=token.original;
    const max=actionPhraseSpan(lower,options,tokens,i,limit);
    let canonical="",canonicalComplete=true;
    for(let n=1;n<=max;n++){
      const part=normalizeTokenLower(tokens[i+n-1]);
      // Canonical normalization may erase punctuation. A missing lexical
      // token cannot silently extend this head into an adjacent sentence.
      // Exact authored multi-token aliases, including punctuation, still work.
      canonicalComplete &&= !!part;
      canonical+=(n===1?"":" ")+part;
      const source=src("action-vocabulary",i,i+n), seen=new Set<string>();
      for(const surface of canonicalComplete?[source.text,canonical]:[source.text]){
        const def=resolveMedicationInstructionAction(surface,options);
        if(!def || seen.has(def.code)) continue;
        seen.add(def.code);
        const frame:AdviceFrame={predicate:{lemma:def.code,semanticClass:def.semanticClass,display:def.display,i18n:def.i18n,
          realizer:def.realizer,realizerConfig:def.realizerConfig,codings:medicationInstructionActionCodings(def),semanticComponents:def.semanticComponents},
          coding:medicationInstructionActionCoding(def),force:def.defaultForce??AdviceForce.Sequence,args:[],span:source.range,
          sourceText:source.text,origin:"grammar"};
        const directive=registerIntrinsicActionDirective(frame,{head:source.range,
          ...(isMedicationInstructionActivityOnlyAlias(def,surface)?{activityForm:"nonfinite" as const}:{}),
          ...(def.safetyScopeTarget?{safetyScopeTarget:true as const}:{})});
        const method=def.administrationMethod ? {...registeredMethodFeature(def,def.code,
          definitionCanRepresentPrimaryAdministration(def)?"administration":"procedure",undefined,n),
          actionOwner:frame,sourceRange:source.range}:undefined;
        const code=def.methodRouteOverride??(!def.suppressMethodRouteHint?def.verbRouteHint:undefined);
        const route=code?{code,text:ROUTE_TEXT[code],sourceRange:source.range}:undefined;
        registerActionLexicalValence(frame,undefined,undefined,undefined,def,method?.headClass==="administration");
        const value:LexicalHead={source,frame,definition:def,directive,method,route};
        out.push(lexeme(headPort,i,i+n,value,source));
      }
    }
    // Quantities are lexical NPs, not administrations. No previously inferred
    // action/dose caches or nominated owner enter this provider's context.
    const quantity=medicationAmountAt(qctx,i);
    if(quantity?.unit) {
      const value=quantity.range?undefined:plainClinicalNumberAt(qctx,i)?.value;
      if(value!==undefined||quantity.range){
        const source=src("quantity-vocabulary",i,quantity.end), dose={value,range:quantity.range,unit:quantity.unit};
        const argument={role:AdviceArgumentRole.Amount,text:source.text,span:source.range,quantity:{value,range:quantity.range,unit:quantity.unit}};
        out.push(lexeme<LocalNominal>(nominalPort,i,quantity.end,{source,argument,dose},source));
      }
    }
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
    const indices=new Set<number>();
    const siteEnd=(end:number)=>{indices.add(end);};
    registeredBodySitePrefixes(tokens,i,limit,input,DEFAULT_BODY_SITE_SNOMED,()=>true,siteEnd);
    if(options?.siteCodeMap)registeredBodySitePrefixes(tokens,i,limit,input,options.siteCodeMap,()=>true,siteEnd);
    for(const end of indices){
      const source=src("anatomical-vocabulary",i,end);
      const value=resolveBodySiteLexemeMeaning(source.text,options?.siteCodeMap,undefined,true);
      if(!value?.definition)continue;
      const {definition:d}=value;
      const site={source:"text" as const,text:value.displayText,coding:value.coding,i18n:value.siteI18n??d.i18n,range:source.range,routeHint:d.routeHint,
        treatmentLocus:d.treatmentLocus,administrationTargetCount:d.administrationTargetCount,nominalWording:value.nominalWording};
      out.push(lexeme<LocalNominal>(nominalPort,i,end,{source,site,argument:{role:AdviceArgumentRole.Site,text:source.text,
        normalized:value.canonical,coding:value.coding,i18n:site.i18n,span:source.range}},source));
    }
    const source=src("lexical-function",i,i+1);
    if(isPerDoseMarker(lower))out.push(lexeme(perDosePort,i,i+1,source,source));
    if(INSTRUCTION_NOMINAL_ARTICLES.has(lower))out.push(lexeme(articlePort,i,i+1,source,source));
    for(const relation of resolveActionRelationSurfaceCandidates(lower))
      out.push(lexeme(governorPort,i,i+1,{source,relation},source));
    const route=getRouteMeaning(token),code=options?.routeMap?.[raw]??options?.routeMap?.[lower]??route?.code;
    if(code)out.push(lexeme(routePort,i,i+1,{source,route:{code,text:route?.text??ROUTE_TEXT[code],sourceRange:source.range}},source));
  }
  return out;
}
