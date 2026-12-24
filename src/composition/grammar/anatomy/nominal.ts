import {DEFAULT_BODY_SITE_SNOMED,normalizeBodySiteKey} from "../../../maps";
import {registeredBodySitePrefixes,resolveBodySiteLexemeMeaning,routeHintFromAnatomy,type ResolvedBodySitePhrase} from "../../../body-site-grammar";
import {AdviceArgumentRole,type BodySiteDefinition,type SiteCodeLookupRequest} from "../../../types";
import {lexeme,type Lexeme} from "../../kernel";
import type {CompositionSourceContext} from "../../source-context";
import {nominalPort,type LocalNominal,type Source} from "../action/terms";

/** A selected surface, not a bilateral coding, licenses distribution. */
export function distributes(d:BodySiteDefinition,text:string):true|undefined {
  const key=normalizeBodySiteKey(text);
  if(d.perTargetText && key===normalizeBodySiteKey(d.perTargetText))return true;
  if(d.perTargetI18n)for(const lang in d.perTargetI18n)if(key===normalizeBodySiteKey(d.perTargetI18n[lang]))return true;
  if(d.perTargetAliases)for(const alias of d.perTargetAliases)if(key===normalizeBodySiteKey(alias))return true;
}

/** Finite registered head occurrences from the existing lexical trie, at one
 * position. No Action/dose/clinical defaults participate in their identity. */
export function anatomicalNominalsAt(ctx:CompositionSourceContext,i:number,src:(provider:string,i:number,j:number)=>Source,out:Lexeme<LocalNominal>[]) {
  const {tokens,options,limit}=ctx,input=ctx.state.input,indices=new Set<number>();
  const siteEnd=(end:number)=>{indices.add(end);};
  registeredBodySitePrefixes(tokens,i,limit,input,DEFAULT_BODY_SITE_SNOMED,()=>true,siteEnd);
  if(options?.siteCodeMap)registeredBodySitePrefixes(tokens,i,limit,input,options.siteCodeMap,()=>true,siteEnd);
  for(const end of indices){
    const source=src("anatomical-vocabulary",i,end);
    const v=resolveBodySiteLexemeMeaning(source.text,options?.siteCodeMap,undefined,true),d=v?.definition;
    if(!v || !d)continue;
    out.push(lexeme<LocalNominal>(nominalPort,i,end,anatomicalReading(v,d,source),source));
  }
}

/** This is evidence for post-selection terminology, not a callback during
 * lexical recognition. Named anatomical heads and their landmarks retain
 * separate ranges; two projections of one selected noun share the receipt. */
export function anatomicalLookup(source:Source,canonical:string):SiteCodeLookupRequest{
  const text=source.text;return {originalText:text,text,normalized:text.toLowerCase(),canonical,isProbe:false,
    inputText:source.input,sourceText:text,range:source.range};
}
/** Construct just the one registered lexical noun on its original source. */
export function anatomicalReading(v:ResolvedBodySitePhrase,d:BodySiteDefinition,source:Source):LocalNominal{
  const lookupRequest={...anatomicalLookup(source,v.resolutionCanonical),nominalModifiers:v.nominalModifiers,spatialRelation:v.spatialRelation};
  const site={lookupRequest,source:"text" as const,text:v.displayText,coding:v.coding,i18n:v.siteI18n??d.i18n,range:source.range,
    routeHint:routeHintFromAnatomy(d,v.resolutionCanonical),distributive:distributes(d,source.text),spatialRelation:v.spatialRelation,
    treatmentLocus:d.treatmentLocus,administrationTargetCount:d.administrationTargetCount,nominalWording:v.nominalWording};
  return {source,site,argument:{role:AdviceArgumentRole.Site,text:source.text,
    normalized:v.canonical,coding:v.coding,i18n:site.i18n,span:source.range}};
}
