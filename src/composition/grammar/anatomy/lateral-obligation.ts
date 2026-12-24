import {THAI_SITE_SIDE_CLASSIFIER} from "../../../locales/site-terms";
import {BODY_SITE_LATERALITIES} from "../../../maps";
import {BODY_SITE_REFINEMENTS} from "../../../body-site-selection";
import {getBodySiteText} from "../../../body-site-lookup";
import {lateralBodySiteDefinition} from "../../../body-site-target";
import {SNOMED_SYSTEM,SNOMED_CT_BILATERAL_QUALIFIER_CODE} from "../../../snomed";
import {lookupBodySiteDefinition,registeredBodySiteSurfaces,resolveBodySiteLexemeMeaning} from "../../../body-site-grammar";
import type {ParseOptions} from "../../../types";
import type {Source,LocalNominal} from "../action/terms";
import type {ControlMarker,CompositionMember,CompositionProgram} from "../../domain";
import {primaryMeasured} from "../action/certified-ports";
import {nominal,resolveNominalSite} from "../action/nominal-regimen";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {lexicalVocabulary,tokenText} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import {codedSelectionKey} from "./selection-semantics";
import {anatomicalReading} from "./nominal";
import {unresolvedLocalModifier} from "../program/residual";
import {selectedMember} from "../program/completion";
import {listConnector} from "../program/list-connector";
import {clinicalSourceRegion} from "../program/source-region";
import {literalSpelling} from "../../lexical-spelling";
import {boundedPort,deriveBinary,deriveUnary,declaredLexical,lexRead,fromLeft,fromRight,slot,oneOf} from "../../bounded";
import {is} from "../../kernel";
import type {Local} from "../coordination/realization";

const unilateral=BODY_SITE_LATERALITIES.filter(s=>s.code!==SNOMED_CT_BILATERAL_QUALIFIER_CODE);
type Side=typeof unilateral[number]["code"];
const axis=oneOf(...unilateral.map(s=>s.code));
type Lead={op:ControlMarker;source:Source;start:number;side:Side};
const introduced=boundedPort<{side:Side},Lead>("anatomy.coordinated-side",{side:axis});
const bound=boundedPort<{},{op:ControlMarker;start:number;target:LocalNominal;donor:CompositionMember;left:CompositionProgram}>("anatomy.source-resolved-side",{});
export const lateralGroup=boundedPort<{},Local>("anatomy.measured-lateral-group",{});

/** Bare "right" is an open side, not an eye. Its only lexical choice is an
 * actual side word; no list of candidate organs is emitted at its position.
 * An explicit local site definition takes precedence over ellipsis. */
export function lateralObligation(options?:ParseOptions){
 const map=options?.siteCodeMap,words:{word:string;code:Side}[]=[];
 for(const s of unilateral)for(const word of [s.textPrefix,...s.localeSuffixes.th,...s.localeSuffixes.th.map(suffix=>THAI_SITE_SIDE_CLASSIFIER+suffix)])if(!lookupBodySiteDefinition(map,word))words.push({word,code:s.code});
 // Use this locale's actual segmentation of each registered spelling. A
 // single Thai side qualifier may occupy two physical tokens under English.
 const physical=map?tokenText<Token>("lower"):tokenText<Token>("grammarText","canonical","lower");
 const table=lexicalVocabulary<typeof words[number],Token>(words,r=>lexVocabulary(r.word,options).map(t=>t.lower),physical);
 const original=boundedPort<{side:Side},Source>("anatomy.original-unilateral-complement",{side:axis},
   declaredLexical(table,{side:lexRead("row","code")},lexRead("source"),{source:"occurrence"}));
 const lexicalPorts=[original],readings=[];
 let side=original;
 if(map){
   // Exact configured anatomical words are not weaker elliptical glosses.
   // Keep genuine normalized aliases, unless the original spelling has its
   // own site or is already issued by the physical side vocabulary.
   const aliases=lexicalVocabulary<typeof words[number],Token>(words,r=>[r.word],tokenText<Token>("grammarText","canonical","lower"));
   const alias=boundedPort<{side:Side},Source>("anatomy.normalized-unilateral-complement",{side:axis},
     declaredLexical(aliases,{side:lexRead("row","code")},lexRead("source"),{source:"occurrence",
       spelling:literalSpelling({text:["word"],mode:"separated-words",comparison:"different",caseFold:true,
         shadowedWords:[...registeredBodySiteSurfaces(map),...words.map(w=>w.word)]})}));
   side=boundedPort<{side:Side},Source>("anatomy.eligible-unilateral-complement",{side:axis});
   lexicalPorts.push(alias);
   for(const input of lexicalPorts)readings.push(deriveUnary({id:"anatomy.admit-side/"+input.id,input,out:side,
     assign:{side:fromLeft("side")},selectedInputs:"left",realize:(_f,s)=>s.value}));
 }
 // Enrollment is the actual semantic counterpart table, not a product of
 // selected histories or a guess from a configured code's display string.
 const sourceRows=Object.keys(BODY_SITE_REFINEMENTS).filter(code=>unilateral.some(s=>BODY_SITE_REFINEMENTS[code].lateralityCode===s.code));
 const targets=new Map<Side,Map<string,NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>>>(),rows:[string,string][]=[];
 for(const side of unilateral){
  const selected=new Map<string,NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>>();targets.set(side.code,selected);
  for(const code of sourceRows){
   const coding={system:SNOMED_SYSTEM,code},first=getBodySiteText(coding);
   if(!first)continue;
   const target=lateralBodySiteDefinition({text:first,coding},side.code,map),name=target?.text;
   if(!name)continue;
   const meaning=resolveBodySiteLexemeMeaning(name,map,undefined,true);
   if(!meaning?.definition)continue;
   for(const system of [SNOMED_SYSTEM,""]){const key=codedSelectionKey({system,code})!;selected.set(key,meaning);rows.push([key,side.code]);}
  }
 }
 const binding=deriveBinary({id:"anatomy.resolve-measured-side",left:primaryMeasured,right:introduced,out:bound,fromRegion:clinicalSourceRegion.prefix,
  leftRequires:[is(slot(primaryMeasured,"basis"),"ordinary"),is(slot(primaryMeasured,"qualified"),false)],
  categorical:{left:"prescribedSite",right:"side",rows},assign:{},selectedInputs:"both",realize:(_f,l,r)=>{
   const m=l.value,s=m.synsem.valence.site!,lead=r.value,meaning=targets.get(lead.side)!.get(codedSelectionKey(s.coding,s.administrationTargetCount)!)!;
   return {left:selectedMember(l),target:anatomicalReading(meaning,meaning.definition!,lead.source),op:lead.op,start:lead.start,donor:m};
  }});
 return {lexicalPorts,phraseRules:[...readings,
  unresolvedLocalModifier("anatomy.unbound-side-wording",side),
  deriveBinary({id:"anatomy.introduce-lateral-complement",left:listConnector,right:side,out:introduced,assign:{side:fromRight("side")},selectedInputs:"both",
   realize:(f,o,s)=>({op:o.value,source:s.value,start:s.start,side:f.side})}),
  binding,
  deriveBinary({id:"anatomy.side-on-measured-nominal",left:bound,right:nominal,out:lateralGroup,fromRegion:clinicalSourceRegion.prefix,
   rightRequires:[is(slot(nominal,"form"),"prescribed"),is(slot(nominal,"place"),"none"),is(slot(nominal,"relative"),false)],
   assign:{},selectedInputs:"both",realize:(_f,l,r)=>{
    const b=l.value,member=resolveNominalSite(r.value,b.target,b.donor);
    return {expr:{left:b.left,marker:b.op,right:selectedMember({value:member,start:b.start,end:r.end})}};
   }})]};
}
