import {selectOcularCompatible} from "../anatomy/ocular-license";
import {originalActivity} from "../nominal/activity";
import {medicationTheme} from "./nominal-theme";
import {undosedTreatmentRules} from "./undosed";
import {mannerGrammar} from "../manner";
import {materialGrammar} from "../material";
import {certifiedCareRules} from "./certified-care";
import {publishMeasuredMember} from "../program/completion";
import {deriveBinary,finiteMeet,deriveUnary,slot,literal,fromLeft,fromRight} from "../../bounded";
import {is,isOneOf,type Lexeme} from "../../kernel";
import {occurrenceCount} from "../quantity/occurrence-count";
import {DEFAULT_UNIT_BY_ROUTE} from "../../../maps";
import {AdviceArgumentRole, type ParseOptions} from "../../../types";
import {actionHeadVocabulary} from "./head-vocabulary";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import {bindSelectedQuantity} from "./quantity";
import {publishActionMember} from "./member";
import {initialAction} from "./initial";
import {freshActionSlots,forwardSlots} from "./slot-projection";
import {routeEquations,nominateRoutes} from "./route";
import {routeVocabulary} from "./route-vocabulary";
import {originalRoute} from "./route-source";
import {nominalRegimens} from "./nominal-regimen";
import {completedOrdinaryAmount,lexicalMeasuredHead,bareMeasure,lexicalPerDose,quantifiedNominal,unmarkedQuantifiedNominal,measuredMemberPort,actionSlots,routeAtom,routePhrase,routePhrasePort} from "./certified-ports";
export * from "./certified-ports";

/** One source pass: a finite registered head and an independently measured NP
 * offer their lexical valences, not proposed sentence ownerships. The original
 * entities stay in the sealed payload. No raw text, accumulating argument list,
 * or unique head/amount IDs flow through Cartesian chart buckets. */
const stockHeads=actionHeadVocabulary();
function family(heads:ReturnType<typeof actionHeadVocabulary>,routes=routePhrase,material=materialGrammar(),theme=medicationTheme(),manner=mannerGrammar(),activities=originalActivity()):GrammarFamily{return {
  configured:{catalogKeys:["instructionActionMap","routeMap","instructionConceptMap"],using:(options:ParseOptions)=>family(options.instructionActionMap?actionHeadVocabulary(options):stockHeads,options.routeMap?routePhrasePort(options.routeMap):routePhrase,options.instructionConceptMap?materialGrammar(options):material,options.instructionConceptMap?medicationTheme(options):theme,options.instructionActionMap||options.instructionConceptMap?mannerGrammar(options):manner,options.instructionConceptMap?originalActivity(options):activities)},
  lexicalPorts:[...manner.lexicalPorts,...activities.lexicalPorts,...theme.lexicalPorts,...material.lexicalPorts,...heads.ports,lexicalPerDose,routeAtom,routes],
  phraseRules:[...manner.phraseRules,...activities.phraseRules,...theme.phraseRules,...undosedTreatmentRules,...material.phraseRules,...heads.rules,...certifiedCareRules,
    ...nominalRegimens,publishMeasuredMember(measuredMemberPort,fromLeft("qualified"),undefined,fromLeft("singularImmediate")),
    deriveUnary({id:"quantity.bare",input:bareMeasure,out:unmarkedQuantifiedNominal,assign:{ocularPermit:fromLeft("ocularPermit"),quantity:fromLeft("quantity"),basis:literal("ordinary")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    deriveUnary({id:"quantity.unmarked",input:unmarkedQuantifiedNominal,out:quantifiedNominal,assign:{ocularPermit:fromLeft("ocularPermit"),quantity:fromLeft("quantity"),basis:fromLeft("basis")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    // The numeral's own span is not expanded to the marker. Grammar incidence
    // already requires true adjacency and prohibits a second per-dose marker.
    deriveBinary({id:"quantity.per-dose",left:lexicalPerDose,right:unmarkedQuantifiedNominal,out:quantifiedNominal,
      rightRequires:[isOneOf(slot(unmarkedQuantifiedNominal,"basis"),"ordinary","infusion")],
      assign:{ocularPermit:fromRight("ocularPermit"),quantity:fromRight("quantity"),basis:fromRight("basis")},selectedInputs:"right",realize:(_f,_marker,n)=>n.value}),
    deriveUnary({id:"action.open-valence",input:lexicalMeasuredHead,out:actionSlots,
      assign:freshActionSlots(),selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
    ...selectOcularCompatible({id:"action.discharge-measured-quantity",left:actionSlots,right:quantifiedNominal,out:actionSlots,
      leftRequires:[isOneOf(slot(actionSlots,"use"),"medication","dependent-medication"),is(slot(actionSlots,"selectedAmount"),false)],
      assign:{...forwardSlots(),ocularPermit:finiteMeet("ocularPermit","ocularPermit",false,true),selectedAmount:literal(true),basis:fromRight("basis")},
      selectedInputs:"both",realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"medication")}),
    // In this word order the licensed unit belongs to the actual original
    // selected recipient, not to the count noun or a neighboring administration.
    deriveBinary({id:"action.discharge-classified-recipient-count",left:actionSlots,right:occurrenceCount,out:actionSlots,
      leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"targetCountEligible"),true)],
      rightRequires:[is(slot(occurrenceCount,"integral"),true),is(slot(occurrenceCount,"countNoun"),true)],
      assign:{...forwardSlots(),selectedAmount:literal(true),basis:literal("ordinary")},selectedInputs:"both",
      realize:(_f,h,count)=>{const {source,n}=count.value,unit=DEFAULT_UNIT_BY_ROUTE[h.value.site!.routeHint!]!,dose={value:n,unit};
        return bindSelectedQuantity({action:h.value},{source,dose,argument:{role:AdviceArgumentRole.Amount,text:source.text,span:source.range,normalized:unit,quantity:dose}},"medication");}}),
    ...nominateRoutes(routes),...routeEquations,
    deriveUnary({id:"action.complete-measured",input:actionSlots,out:measuredMemberPort,
      requires:completedOrdinaryAmount,
      assign:{singularImmediate:fromLeft("singularImmediate"),kind:literal("measured"),qualified:fromLeft("selectedIndication"),timeAuthority:literal("open-action"),before:literal(true),after:literal(true),negative:fromLeft("negative")},
      selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)})
  ]
};}
export const measuredActionGrammar=family(stockHeads);
