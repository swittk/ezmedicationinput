import {qualifiedAction} from "./slot-projection";
import {governedPresentationSeries} from "../quantity/strength";
import {identicalSlots} from "./slot-projection";
import {distinctPresentations,otherMeasures,themeMeasures} from "../quantity/product-compatibility";
import {factorOperator,countedScalar,scalarArguments,countedScalarRules} from "../quantity/daily-factors";
import {selectOcularCompatible} from "../anatomy/ocular-license";
import {originalActivity} from "../nominal/activity";
import {medicationTheme} from "./nominal-theme";
import {undosedTreatmentRules} from "./undosed";
import {mannerGrammar} from "../manner";
import {materialGrammar} from "../material";
import {certifiedCareRules} from "./certified-care";
import {publishMeasuredMember} from "../program/completion";
import {deriveBinary,deriveUnary,finiteMeet,slot,literal,fromLeft,fromRight} from "../../bounded";
import {is,isOneOf,present,agree,type Lexeme} from "../../kernel";
import {occurrenceCount} from "../quantity/occurrence-count";
import {DEFAULT_UNIT_BY_ROUTE} from "../../../maps";
import {AdviceArgumentRole, type ParseOptions} from "../../../types";
import {actionHeadVocabulary} from "./head-vocabulary";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import {bindDeclaredDose,bindSelectedQuantity} from "./quantity";
import {publishActionMember} from "./member";
import {initialAction} from "./initial";
import {forwardValenceHead,openValenceSlots,forwardSlots} from "./slot-projection";
import {bindRoute,routeEquations,nominateRoutes} from "./route";
import {routeVocabulary} from "./route-vocabulary";
import {originalRoute} from "./route-source";
import {nominalRegimens} from "./nominal-regimen";
import {forwardMeasured,copySelectedAddress,completedOrdinaryAmount,lexicalMeasuredHead,valenceHead,bareMeasure,lexicalPerDose,markedMeasure,quantifiedNominal,unmarkedQuantifiedNominal,measuredMemberPort,primaryMeasured,actionSlots,openActionSlots,routeAtom,routePhrase,routePhrasePort} from "./certified-ports";
export * from "./certified-ports";

/** One source pass: a finite registered head and an independently measured NP
 * offer their lexical valences, not proposed sentence ownerships. The original
 * entities stay in the sealed payload. No raw text, accumulating argument list,
 * or unique head/amount IDs flow through Cartesian chart buckets. */
// A head declaring that its measured complement defines a dose becomes a
// positive medication exactly when that complement is selected, not on a
// bare verb, a lab-test count, an elided object or an unmeasured material.
function measuredQuantity(pending:boolean,declared=false){return selectOcularCompatible({id:"action.discharge-measured-quantity"+(declared?"/declared-dose":pending?"/pending-runtime":""),left:openActionSlots,right:quantifiedNominal,out:openActionSlots,categorical:themeMeasures,
      leftRequires:[declared?is(slot(openActionSlots,"use"),"repeat-defined"):isOneOf(slot(openActionSlots,"use"),"medication","dependent-medication","route-dependent"),is(slot(openActionSlots,"selectedAmount"),false),is(slot(openActionSlots,"selectedRuntime"),pending)],rightRequires:declared?[is(slot(quantifiedNominal,"basis"),"ordinary")]:pending?[is(slot(quantifiedNominal,"runtime"),true)]:[],
      assign:{...forwardSlots(),...(declared?{use:literal("medication")} : {}),prescribedUnit:fromRight("formUnit"),ocularPermit:finiteMeet("ocularPermit","ocularPermit",false,true),selectedAmount:literal(true),basis:fromRight("basis"),carrierRuntime:finiteMeet("carrierRuntime","runtime",false,true)},
      selectedInputs:"both",realize:(_f,h,n)=>declared?bindDeclaredDose({action:h.value},n.value):bindSelectedQuantity({action:h.value},n.value,"medication")});}
const stockHeads=actionHeadVocabulary();
function family(heads:ReturnType<typeof actionHeadVocabulary>,routes=routePhrase,material=materialGrammar(),theme=medicationTheme(),manner=mannerGrammar(),activities=originalActivity()):GrammarFamily{return {
  configured:{byLocale:true,catalogKeys:["instructionActionMap","routeMap","instructionConceptMap","unitMap"],using:(options:ParseOptions)=>family(options.instructionActionMap?actionHeadVocabulary(options):stockHeads,options.routeMap?routePhrasePort(options.routeMap):routePhrase,options.instructionConceptMap||options.unitMap?materialGrammar(options):material,medicationTheme(options),options.instructionActionMap||options.instructionConceptMap?mannerGrammar(options):manner,options.instructionConceptMap?originalActivity(options):activities)},
  lexicalPorts:[factorOperator,...manner.lexicalPorts,...activities.lexicalPorts,...theme.lexicalPorts,...material.lexicalPorts,...heads.ports,lexicalPerDose,routeAtom,routes],
  phraseRules:[...governedPresentationSeries(heads.originalHeads),...manner.phraseRules,...activities.phraseRules,...theme.phraseRules,...undosedTreatmentRules,...material.phraseRules,...heads.rules,...certifiedCareRules,
    // A preposed measured pharmaceutical nominal fills the same actual finite
    // medication's Amount. Independent punctuation, a bare count, a procedure,
    // or a negated head cannot act as its receiving Action.
    deriveBinary({id:"action.preposed-dose-form",left:bareMeasure,right:valenceHead,out:openActionSlots,
     leftRequires:[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"presentation"),true),is(slot(bareMeasure,"visitClassifier"),false)],
     rightRequires:[is(slot(valenceHead,"use"),"medication"),is(slot(valenceHead,"method"),true)],
     assign:{...openValenceSlots(fromRight),selectedAmount:literal(true),basis:literal("ordinary"),prescribedUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),carrierRuntime:literal(false)},
     selectedInputs:"both",realize:(_f,n,h)=>bindSelectedQuantity({action:initialAction(h.value)},n.value,"medication")}),
    ...scalarArguments,...countedScalarRules,...(["unrouted","fill","confirm"] as const).map(mode=>deriveBinary({id:"action.overt-unitless-cadence/"+mode,left:valenceHead,right:countedScalar,out:openActionSlots,weight:-1,
     leftRequires:[is(slot(valenceHead,"use"),"medication"),is(slot(valenceHead,"directiveMode"),"plain"),...(mode==="fill"?[is(slot(valenceHead,"route"),null)]:[]),...(mode!=="unrouted"?[is(slot(valenceHead,"method"),true)]:[])],rightRequires:[mode==="unrouted"?is(slot(countedScalar,"route"),null):present(slot(countedScalar,"route"))],
     unify:mode==="confirm"?[agree(slot(valenceHead,"route"),slot(countedScalar,"route"))]:undefined,
     assign:{...openValenceSlots(),selectedAmount:literal(true),basis:literal("ordinary"),selectedTime:literal(true),cadence:literal(true),temporalFringe:literal(true),explicitRoute:literal(mode!=="unrouted"),route:mode==="unrouted"?fromLeft("route"):fromRight("route"),carrierRuntime:literal(false),prescribedUnit:literal(null),ocularPermit:literal(false)},
     selectedInputs:"both",realize:(_f,h,n)=>{const a=initialAction(h.value),x=n.value,c=bindSelectedQuantity({action:x.place?bindRoute(a,x.place.route):a},x.amount,"medication");return {...c,standingTime:x.time};}})),
    deriveUnary({id:"action.single-prescription-valences",input:openActionSlots,out:actionSlots,requires:[is(slot(openActionSlots,"sharedPositions"),false)],assign:identicalSlots(),selectedInputs:"left",realize:(_f,a)=>a.value}),
    ...nominalRegimens,deriveUnary({id:"action.publish-primary-term",input:primaryMeasured,out:measuredMemberPort,assign:forwardMeasured,selectedInputs:"left",realize:(_f,m)=>m.value}),publishMeasuredMember(measuredMemberPort,fromLeft("qualified"),undefined,fromLeft("singularImmediate")),
    // Carry only the observed runtime eligibility of this Amount to its
    // selecting Action. The head's own license is intersected once there.
    ...([
      ["quantity.bare","measure",false,[is(slot(bareMeasure,"dimension"),"administration-unit"),isOneOf(slot(bareMeasure,"formUnit"),...otherMeasures)]],
      ["quantity.bare-discrete-form","distinct-form",false,[is(slot(bareMeasure,"dimension"),"administration-unit"),isOneOf(slot(bareMeasure,"formUnit"),...distinctPresentations)]],
      ["quantity.bare-volume-interval","measure",false,[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"range")]],
      ["quantity.bare-volume-point","measure",true,[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")]],
      ["quantity.bare-active","measure",true,[isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity","weight-adjusted-active")]]
    ] as const).map(([id,physical,eligible,requires])=>deriveUnary({id,input:bareMeasure,out:unmarkedQuantifiedNominal,requires:[...requires],assign:{physical:literal(physical),formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),quantity:fromLeft("quantity"),basis:literal("ordinary"),runtime:literal(eligible)},selectedInputs:"left",realize:(_f,n)=>id==="quantity.bare-volume-point"?{...n.value,volumeMeasure:true as const}:n.value})),
    deriveUnary({id:"quantity.unmarked",input:unmarkedQuantifiedNominal,out:markedMeasure,assign:{physical:fromLeft("physical"),formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),quantity:fromLeft("quantity"),basis:fromLeft("basis"),runtime:fromLeft("runtime")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    // The numeral's own span is not expanded to the marker. Grammar incidence
    // already requires true adjacency and prohibits a second per-dose marker.
    deriveBinary({id:"quantity.per-dose",left:lexicalPerDose,right:unmarkedQuantifiedNominal,out:markedMeasure,
      rightRequires:[isOneOf(slot(unmarkedQuantifiedNominal,"basis"),"ordinary","carrier")],
      assign:{physical:fromRight("physical"),formUnit:fromRight("formUnit"),ocularPermit:fromRight("ocularPermit"),quantity:fromRight("quantity"),basis:fromRight("basis"),runtime:fromRight("runtime")},selectedInputs:"right",realize:(_f,_marker,n)=>n.value}),
    deriveUnary({id:"action.unmarked-valence-head",input:lexicalMeasuredHead,out:valenceHead,assign:{...forwardValenceHead(),directiveMode:literal("plain")},selectedInputs:"left",realize:(_f,h)=>h.value}),
    deriveUnary({id:"action.open-valence",input:valenceHead,out:openActionSlots,
      assign:openValenceSlots(),selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
    ...measuredQuantity(false),...measuredQuantity(true),...measuredQuantity(false,true),
    // A dispensing reading of measured rinse/swish requires the selected
    // liquid volume. The same otherwise procedural head cannot dispense a
    // tablet or a carrier merely because an arbitrary quantity follows it.
    deriveBinary({id:"action.contact-liquid-amount",left:actionSlots,right:bareMeasure,out:openActionSlots,
      leftRequires:[is(slot(actionSlots,"durationValence"),"contact"),is(slot(actionSlots,"use"),"preparation"),is(slot(actionSlots,"selectedAmount"),false)],
      rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"positive"),true)],assign:{...forwardSlots(),use:literal("medication"),selectedAmount:literal(true),basis:literal("ordinary"),prescribedUnit:fromRight("formUnit"),ocularPermit:literal(false),carrierRuntime:literal(false)},
      selectedInputs:"both",realize:(_f,h,n)=>bindDeclaredDose({action:h.value},n.value)}),
    // In this word order the licensed unit belongs to the actual original
    // selected recipient, not to the count noun or a neighboring administration.
    deriveBinary({id:"action.discharge-classified-recipient-count",left:actionSlots,right:occurrenceCount,out:openActionSlots,
      leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"targetCountEligible"),true)],
      rightRequires:[is(slot(occurrenceCount,"precision"),"point"),is(slot(occurrenceCount,"countNoun"),true)],
      assign:{...forwardSlots(),selectedAmount:literal(true),basis:literal("ordinary"),carrierRuntime:literal(false)},selectedInputs:"both",
      realize:(_f,h,count)=>{const {source,n}=count.value,unit=DEFAULT_UNIT_BY_ROUTE[h.value.site!.routeHint!]!,dose={value:n,unit};
        return bindSelectedQuantity({action:h.value},{source,dose,argument:{role:AdviceArgumentRole.Amount,text:source.text,span:source.range,normalized:unit,quantity:dose}},"medication");}}),
    ...nominateRoutes(routes),...routeEquations,
    // "qualified" is the program's reference restriction: a selected
    // physical flow is a legitimate positive prescription, but is not the
    // per-administration Amount which an unqualified successor may inherit.
    // A carrier occupies its own argument until publication. The administered
    // quantity remains the active amount, not the carrier or a pump-rate.
    ...([["ordinary",false],["ordinary",true],["possible",false],["possible",true],["rate",false]] as const)
      .map(([basis,carried])=>deriveUnary({id:
      (basis==="ordinary"?"action.complete-measured":basis==="rate"?"action.complete-flow":"action.complete-optional-measured")+(carried?"/admixture":""),input:actionSlots,out:primaryMeasured,
      requires:[basis==="rate"?isOneOf(slot(actionSlots,"use"),"medication","flow-dependent"):is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),...(carried?[is(slot(actionSlots,"carrierRuntime"),true)]:[]),...(basis==="rate"?[is(slot(actionSlots,"basis"),"rate")]:[carried?is(slot(actionSlots,"basis"),"carrier"):isOneOf(slot(actionSlots,"basis"),"ordinary","allocated"),(basis==="possible"?is(slot(actionSlots,"directiveMode"),"permission"):isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"))])],
      assign:{...copySelectedAddress(fromLeft),basis:carried?literal("ordinary"):fromLeft("basis"),singularImmediate:fromLeft("singularImmediate"),kind:literal("measured"),qualified:basis==="ordinary"?qualifiedAction:literal(true),timeAuthority:literal("open-action"),before:literal(true),after:literal(true),negative:fromLeft("negative")},
      selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)}))
  ]
};}
export const measuredActionGrammar=family(stockHeads);
