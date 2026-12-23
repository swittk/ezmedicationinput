import {publishMeasuredMember} from "../program/completion";
import {deriveBinary,deriveUnary,slot,literal,fromLeft,fromRight} from "../../bounded";
import {originalFact,originalReading,originalMatch} from "../../original-source";
import {is,type Lexeme} from "../../kernel";
import type {ParseOptions} from "../../../types";
import {actionHeadVocabulary} from "./head-vocabulary";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import {sourceOf} from "./head-source";
import {originalQuantity,dottedQuantity} from "./quantity-source";
import {bindSelectedQuantity} from "./quantity";
import {publishActionMember} from "./member";
import {initialAction} from "./initial";
import {forwardHead} from "./slot-projection";
import {routeEquations} from "./route";
import {routeVocabulary} from "./route-vocabulary";
import {explicitRouteAt} from "./route-source";
import {lexicalMeasuredHead,lexicalMeasure,lexicalDottedMeasure,bareMeasure,lexicalPerDose,quantifiedNominal,measuredMemberPort,actionSlots,routeAtom,routePhrase} from "./certified-ports";
export * from "./certified-ports";
import {isPerDoseMarker,normalizeTokenLower} from "../../../hpsg/lexical-classes";

/** One source pass: a finite registered head and an independently measured NP
 * offer their lexical valences, not proposed sentence ownerships. The original
 * entities stay in the sealed payload. No raw text, accumulating argument list,
 * or unique head/amount IDs flow through Cartesian chart buckets. */
const quantitySources=[[originalQuantity,lexicalMeasure],[dottedQuantity,lexicalDottedMeasure]] as const;
export function measuredLexicalReceipts(ctx:CompositionSourceContext,heads=stockHeads){
  const out:Lexeme<any>[]=[],src=sourceOf(ctx);
  for(let i=0;i<ctx.limit;i++){
    heads.emit(ctx,i,out);
    for(const [table,p] of quantitySources){
      const m=table.at(ctx.tokens,i,ctx);if(m)out.push(originalMatch(ctx,p,m,m.row.source));
    }

    const route=explicitRouteAt(ctx,i,src("route-vocabulary",i,i+1));if(route)out.push(originalReading(ctx,routeAtom,i,i+1,{route:route.route.code},route));
    for(const match of routeVocabulary.at(ctx.tokens,i)){
      if(match.end>ctx.limit)continue;
      out.push(originalMatch(ctx,routePhrase,match,src("route-vocabulary",i,match.end)));
    }
    if(isPerDoseMarker(normalizeTokenLower(ctx.tokens[i]))){
      const original=src("amount-marker",i,i+1);
      out.push(originalFact(ctx,lexicalPerDose,i,i+1,{marker:true},original,original));
    }
  }
  return out;
}
const stockHeads=actionHeadVocabulary();
function family(heads:ReturnType<typeof actionHeadVocabulary>):GrammarFamily{return {
  configured:{catalogKeys:["instructionActionMap"],using:(options:ParseOptions)=>family(actionHeadVocabulary(options))},
  lexicalPorts:[...heads.ports,lexicalMeasure,lexicalDottedMeasure,lexicalPerDose,routeAtom,routePhrase],lexicalReceipts:ctx=>measuredLexicalReceipts(ctx,heads),
  phraseRules:[...heads.rules,
    publishMeasuredMember(measuredMemberPort),
    ...quantitySources.map(([,input])=>deriveUnary({id:"quantity.nominal/"+input.id,input,out:bareMeasure,assign:{quantity:fromLeft("quantity")},realize:(_f,n)=>n.value})),
    deriveUnary({id:"quantity.bare",input:bareMeasure,out:quantifiedNominal,assign:{quantity:fromLeft("quantity"),basis:literal("ordinary")},realize:(_f,n)=>n.value}),
    // The numeral's own span is not expanded to the marker. Grammar incidence
    // already requires true adjacency and prohibits a second per-dose marker.
    deriveBinary({id:"quantity.per-dose",left:lexicalPerDose,right:bareMeasure,out:quantifiedNominal,
      assign:{quantity:fromRight("quantity"),basis:literal("ordinary")},realize:(_f,_marker,n)=>n.value}),
    deriveUnary({id:"action.open-valence",input:lexicalMeasuredHead,out:actionSlots,
      assign:{...forwardHead(),selectedAmount:literal(false),explicitRoute:literal(false),basis:literal("none")},realize:(_f,h)=>initialAction(h.value)}),
    deriveBinary({id:"action.discharge-measured-quantity",left:actionSlots,right:quantifiedNominal,out:actionSlots,
      leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),false)],
      assign:{...forwardHead(),explicitRoute:fromLeft("explicitRoute"),selectedAmount:literal(true),basis:fromRight("basis")},
      realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"medication")}),
    ...routeEquations,
    deriveUnary({id:"action.complete-measured",input:actionSlots,out:measuredMemberPort,
      requires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")],
      assign:{kind:literal("measured"),before:literal(true),after:literal(true),owner:fromLeft("owner"),negative:fromLeft("negative")},
      realize:(_f,a)=>publishActionMember(a.value)})
  ]
};}
export const measuredActionGrammar=family(stockHeads);
