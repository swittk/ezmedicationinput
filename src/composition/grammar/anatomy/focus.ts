import {boundedPort,lexicalVocabulary,declaredLexical,tokenText,lexRead} from "../../bounded";
import {localizedSiteAttributePrecedes,BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N,BODY_SITE_POSTPOSITIVE_MODIFIERS,BODY_SITE_ATTRIBUTIVE_MODIFIERS} from "../../../hpsg/lexical-classes";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import {applyBodySiteNominalModifiersEnglish} from "../../../body-site-nominal";
import {literalSpelling} from "../../lexical-spelling";
import type {NominalSiteWording} from "../../../body-site-nominal-wording";
import type {Token} from "../../../parser-state";
import type {LocalNominal,Source} from "../action/terms";
type Attribute = {surface:string;words:string[];lemma:string};
const leading:Attribute[]=[],trailing:Attribute[]=[],focusTail:Attribute[]=[];
function offer(lemma:string,surface:string,position:Attribute[]){
 const words=lexVocabulary(surface).map(t=>t.lower);
 if(words.length)position.push({lemma,surface,words});
}
for(const lemma of BODY_SITE_ATTRIBUTIVE_MODIFIERS){
 if(!BODY_SITE_POSTPOSITIVE_MODIFIERS.has(lemma))offer(lemma,lemma,leading);
 if(BODY_SITE_POSTPOSITIVE_MODIFIERS.has(lemma))offer(lemma,lemma,focusTail);
 const translated=BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[lemma];
 for(const locale in translated)
  offer(lemma,translated[locale],BODY_SITE_POSTPOSITIVE_MODIFIERS.has(lemma)?focusTail:localizedSiteAttributePrecedes(lemma,locale)?leading:trailing);
}
const vocabulary=(rows:readonly Attribute[])=>lexicalVocabulary<Attribute,Token>(rows,r=>r.words,tokenText<Token>("lower"));
const table=vocabulary(trailing),pre=vocabulary(leading);
export interface Focus{source:Source;lemma:string}
const mark=(id:string,v:typeof table)=>boundedPort<{},Focus>(id,{},declaredLexical<typeof table,{},Source,Focus>(v,{},
 {realize:({source,match})=>({source,lemma:match.row.lemma})},{source:"occurrence",preference:lexRead("row","lemma"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
export const siteAttributeTail=mark("anatomy.localized-postposed-attribute",table),siteAttributeLead=mark("anatomy.preposed-attribute",pre);
export const siteFocus=mark("anatomy.postpositive-focus",vocabulary(focusTail));
// A genuine whole-token canonical focus (including an installed localized
// equivalent of “only”) already licenses a leading particle. A translated
// qualitative adjective does not acquire this word order from its gloss.
const particles=lexicalVocabulary(Array.from(BODY_SITE_POSTPOSITIVE_MODIFIERS),v=>[v],tokenText<Token>("canonical","lower"));
export const siteFocusLead=boundedPort<{},Focus>("anatomy.preposed-focus",{},declaredLexical<typeof particles,{},Source,Focus>(particles,{},
 {realize:({match,source})=>({source,lemma:match.row})},{source:"occurrence"}));
/** Restricts the already selected noun; cannot become a second Site, a dose,
 * or an independent time restriction. Keep the exact native target coding. */
export function focusedSite(n:LocalNominal,f:Focus):LocalNominal{
 const before=f.source.range.end<=n.source.range.start,first=before?f.source:n.source,last=before?n.source:f.source;
 const old=n.site?.nominalWording,prior=old?.focus,modifiers=prior?[...prior.modifiers,f.lemma]:[f.lemma];
 const s=n.site!,range={start:first.range.start,end:last.range.end},text=n.source.input.slice(range.start,range.end),
  source={...n.source,range,text,first:first.first,last:last.last},head=prior?.head??s.i18n??{en:s.text??n.argument.normalized??n.argument.text},
  base=head.en??s.text??n.argument.normalized??n.argument.text,canonical=applyBodySiteNominalModifiersEnglish(prior?old!.canonical:base,[f.lemma]),
  wording:NominalSiteWording={canonical,source:canonical,includeHeadLabels:true,focus:{head,canonical:base,modifiers,preserveOrder:true}};
 const arg:PresentationArgument={...n.argument,text,span:range,normalized:canonical,[argumentPresentation]:{kind:"nominal-site",wording}};
 const lookupRequest=s.lookupRequest&&{...s.lookupRequest,originalText:text,text,normalized:text.toLowerCase(),sourceText:text,range,nominalModifiers:modifiers};
 return {...n,source,argument:arg,site:{...s,text:canonical,range,nominalWording:wording,lookupRequest}};
}
