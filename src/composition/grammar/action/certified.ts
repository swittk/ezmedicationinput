import {publishMember} from "../program/completion";
import {boundedPort,oneOf,deriveBinary,deriveUnary,slot,lexicalFact,literal,fromLeft,fromRight} from "../../bounded";
import {is,type Lexeme} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionMember} from "../../domain";
import type {CompositionSourceContext} from "../../source-context";
import {lexicalActionHeadsAt,sourceOf} from "./head-source";
import {quantityNominalsAt} from "./quantity-source";
import {quantityLicense,bindSelectedQuantity} from "./quantity";
import {publishActionMember} from "./member";
import {initialAction} from "./initial";
import type {LexicalHead,LocalNominal,Source} from "./terms";
import {isPerDoseMarker,normalizeTokenLower} from "../../../hpsg/lexical-classes";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";

type HeadUse=ReturnType<typeof quantityLicense>|"nonfinite";
const headUses=oneOf("medication","withholding","repeat","preparation","none","nonfinite"),yes=oneOf(true),k=oneOf("measured");
export const lexicalMeasuredHead=boundedPort<{use:HeadUse},LexicalHead>("action.finite-head-atom",{use:headUses},{lexical:"unit"});
const lexicalMeasure=boundedPort<{quantity:true},LocalNominal>("action.quantity-atom",{quantity:yes},{lexical:"span"});
const lexicalPerDose=boundedPort<{marker:true},Source>("action.per-dose-atom",{marker:yes},{lexical:"unit"});
const measure=boundedPort<{quantity:true},LocalNominal>("action.measured-complement",{quantity:yes});
export interface MeasuredFrontier {readonly kind:"measured";readonly before:true;readonly after:true}
export const measuredMemberPort=boundedPort<MeasuredFrontier,CompositionMember>("action.measured-member",{kind:k,before:yes,after:yes});

/** One source pass: a finite registered head and an independently measured NP
 * offer their lexical valences, not proposed sentence ownerships. The original
 * entities stay in the sealed payload. No raw text, accumulating argument list,
 * or unique head/amount IDs flow through Cartesian chart buckets. */
export function measuredLexicalReceipts(ctx:CompositionSourceContext){
  const out:Lexeme<any>[]=[],src=sourceOf(ctx);
  for(let i=0;i<ctx.limit;i++){
    lexicalActionHeadsAt(ctx,i,src,(start,end,h)=>{
      // Exact unit extent is licensed by the certified port. Multi-token
      // registered heads need a trie-width certificate, not a clipped match.
      if(end!==start+1)return;
      const use:HeadUse=h.directive.activityForm==="nonfinite" ? "nonfinite" : quantityLicense(h.definition);
      const eligible=use!=="medication" || definitionCanRepresentPrimaryAdministration(h.definition) && !h.frame.polarity && !h.frame.modality && !h.requiredConcepts?.length;
      out.push(lexicalFact(lexicalMeasuredHead,start,end,{use:eligible?use:"none"},h.source,h));
    });
    quantityNominalsAt(ctx,i,src,(start,end,n)=>out.push(lexicalFact(lexicalMeasure,start,end,{quantity:true},n.source,n)));
    if(isPerDoseMarker(normalizeTokenLower(ctx.tokens[i]))){
      const original=src("amount-marker",i,i+1);
      out.push(lexicalFact(lexicalPerDose,i,i+1,{marker:true},original,original));
    }
  }
  return out;
}
export const measuredActionGrammar:GrammarFamily={
  lexicalPorts:[lexicalMeasuredHead,lexicalMeasure,lexicalPerDose],lexicalReceipts:measuredLexicalReceipts,
  phraseRules:[
    publishMember(measuredMemberPort),
    deriveUnary({id:"quantity.bare",input:lexicalMeasure,out:measure,assign:{quantity:fromLeft("quantity")},realize:(_f,n)=>n.value}),
    // The numeral's own span is not expanded to the marker. Grammar incidence
    // already requires true adjacency and prohibits a second per-dose marker.
    deriveBinary({id:"quantity.per-dose",left:lexicalPerDose,right:lexicalMeasure,out:measure,
      assign:{quantity:fromRight("quantity")},realize:(_f,_marker,n)=>n.value}),
    deriveBinary({id:"action.discharge-measured-quantity",left:lexicalMeasuredHead,right:measure,out:measuredMemberPort,
      leftRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],assign:{kind:literal("measured"),before:literal(true),after:literal(true)},
      realize:(_f,h,n)=>publishActionMember(bindSelectedQuantity({action:initialAction(h.value)},n.value,"medication"))})
  ]
};
