import {certifiedCareRules} from "./certified-care";
import {publishMeasuredMember} from "../program/completion";
import {deriveBinary,deriveUnary,slot,literal,fromLeft,fromRight} from "../../bounded";
import {originalMatch} from "../../original-source";
import {is,isOneOf,type Lexeme} from "../../kernel";
import type {ParseOptions} from "../../../types";
import {actionHeadVocabulary} from "./head-vocabulary";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import {sourceOf} from "./head-source";
import {originalQuantity,dottedQuantity,perDoseVocabulary} from "./quantity-source";
import {bindSelectedQuantity} from "./quantity";
import {publishActionMember} from "./member";
import {initialAction} from "./initial";
import {forwardHead,forwardSlots} from "./slot-projection";
import {routeEquations,nominateRoutes} from "./route";
import {routeVocabulary} from "./route-vocabulary";
import {originalRoute} from "./route-source";
import {lexicalMeasuredHead,lexicalMeasure,lexicalDottedMeasure,bareMeasure,lexicalPerDose,quantifiedNominal,unmarkedQuantifiedNominal,measuredMemberPort,actionSlots,routeAtom,routePhrase,routePhrasePort} from "./certified-ports";
export * from "./certified-ports";

/** One source pass: a finite registered head and an independently measured NP
 * offer their lexical valences, not proposed sentence ownerships. The original
 * entities stay in the sealed payload. No raw text, accumulating argument list,
 * or unique head/amount IDs flow through Cartesian chart buckets. */
const quantitySources=[[originalQuantity,lexicalMeasure],[dottedQuantity,lexicalDottedMeasure]] as const;
const stockHeads=actionHeadVocabulary();
function family(heads:ReturnType<typeof actionHeadVocabulary>,routes=routePhrase):GrammarFamily{return {
  configured:{catalogKeys:["instructionActionMap","routeMap"],using:(options:ParseOptions)=>family(options.instructionActionMap?actionHeadVocabulary(options):stockHeads,options.routeMap?routePhrasePort(options.routeMap):routePhrase)},
  lexicalPorts:[...heads.ports,lexicalMeasure,lexicalDottedMeasure,lexicalPerDose,routeAtom,routes],
  phraseRules:[...heads.rules,...certifiedCareRules,
    publishMeasuredMember(measuredMemberPort),
    ...quantitySources.map(([,input])=>deriveUnary({id:"quantity.nominal/"+input.id,input,out:bareMeasure,assign:{positive:fromLeft("positive"),visitClassifier:fromLeft("visitClassifier"),quantity:fromLeft("quantity"),dimension:fromLeft("dimension"),precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,n)=>n.value})),
    deriveUnary({id:"quantity.bare",input:bareMeasure,out:unmarkedQuantifiedNominal,assign:{quantity:fromLeft("quantity"),basis:literal("ordinary")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    deriveUnary({id:"quantity.unmarked",input:unmarkedQuantifiedNominal,out:quantifiedNominal,assign:{quantity:fromLeft("quantity"),basis:fromLeft("basis")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    // The numeral's own span is not expanded to the marker. Grammar incidence
    // already requires true adjacency and prohibits a second per-dose marker.
    deriveBinary({id:"quantity.per-dose",left:lexicalPerDose,right:unmarkedQuantifiedNominal,out:quantifiedNominal,
      rightRequires:[isOneOf(slot(unmarkedQuantifiedNominal,"basis"),"ordinary","infusion")],
      assign:{quantity:fromRight("quantity"),basis:fromRight("basis")},selectedInputs:"right",realize:(_f,_marker,n)=>n.value}),
    deriveUnary({id:"action.open-valence",input:lexicalMeasuredHead,out:actionSlots,
      assign:{...forwardHead(),selectedIndication:literal(false),selectedTime:literal(false),selectedSite:literal(false),selectedAmount:literal(false),explicitRoute:literal(false),basis:literal("none")},selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
    deriveBinary({id:"action.discharge-measured-quantity",left:actionSlots,right:quantifiedNominal,out:actionSlots,
      leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),false)],
      assign:{...forwardSlots(),selectedAmount:literal(true),basis:fromRight("basis")},
      selectedInputs:"both",realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"medication")}),
    ...nominateRoutes(routes),...routeEquations,
    deriveUnary({id:"action.complete-measured",input:actionSlots,out:measuredMemberPort,
      requires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")],
      assign:{kind:literal("measured"),timeAuthority:literal("open-action"),before:literal(true),after:literal(true),owner:fromLeft("owner"),negative:fromLeft("negative")},
      selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)})
  ]
};}
export const measuredActionGrammar=family(stockHeads);
