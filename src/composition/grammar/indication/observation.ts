import {boundedPort,declaredLexical,deriveBinary,deriveUnary,commonFinite,fromLeft,fromRight,lexCase,lexConst,literal,oneOf,slot,lexRead,tokenText,lexicalVocabulary} from "../../bounded";
import {is} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {AdviceArgumentRole} from "../../../types";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {DOSE_COMPARATOR_PREFIXES,DOSE_COMPARATOR_SYMBOLS,OBSERVATION_EPISODE_WORDS} from "../../../hpsg/lexical-classes";
import {predicatedFinding} from "../finding";
import {magnitude,marker,quantityExtent} from "../quantity/number-ports";
import {occurrenceCount,type OccurrenceCount} from "../quantity/occurrence-count";
import {originalDenominator,measuredDuration} from "../temporal/period-port";
import {distributivePeriod,retrospectiveWindow,observationPeriods} from "./observation-period";
import {observedFinding,nominalFinding,upperVisitLayout} from "./observation-ports";

/** A classifier belongs to the finding only if the author actually compares
 * the number of occurrences or names an episode. An ordinary frequency or
 * a different medicine unit supplies neither proof. A denominator extends
 * that same observation; it never becomes a drug limit or an order. */
const episode=marker("finding.episode-noun",OBSERVATION_EPISODE_WORDS);
const named=boundedPort<{visit:boolean},OccurrenceCount>("finding.classified-count",{visit:oneOf(false,true)});
const cmpRows:{words:readonly string[];op:string}[]=[];
for(const candidates of DOSE_COMPARATOR_PREFIXES.values())for(const {words,comparator:op} of candidates)
 if(op!=="~")cmpRows.push({words,op});
for(const w of Object.keys(DOSE_COMPARATOR_SYMBOLS))if(DOSE_COMPARATOR_SYMBOLS[w]!=="~")cmpRows.push({words:[w],op:DOSE_COMPARATOR_SYMBOLS[w]});
const table=lexicalVocabulary<typeof cmpRows[number],Token>(cmpRows,r=>r.words,tokenText<Token>("canonical","lower"));
const comparison=boundedPort<{upperVisit:boolean},Source>("finding.occurrence-comparator",upperVisitLayout,declaredLexical(table,{upperVisit:lexCase(lexRead("row","op"),[["<=",lexConst(true)]],lexConst(false))},lexRead("source"),{source:"occurrence"}));
const count=boundedPort<{upperVisit:boolean},Source>("finding.licensed-count",upperVisitLayout);
const frontDistributed=boundedPort<{upperVisit:boolean},Source>("finding.comparison-with-distributive-period",upperVisitLayout);
const measured=boundedPort<{upperVisit:boolean},Source>("finding.quantitative-modifier",upperVisitLayout);
const through=(l:Source,r:Source)=>quantityExtent(l,r.last,"finding.frequency");
const windows=observationPeriods(measuredDuration);
export const observationGrammar:GrammarFamily={lexicalPorts:[episode,comparison,...windows.lexicalPorts],phraseRules:[...windows.phraseRules,
 deriveUnary({id:"finding.actual-occurrence-count",input:occurrenceCount,out:named,requires:[is(slot(occurrenceCount,"precision"),"point"),is(slot(occurrenceCount,"countNoun"),true)],
  assign:{visit:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.cardinal-episodes",left:magnitude,right:episode,out:named,leftRequires:[is(slot(magnitude,"precision"),"point"),is(slot(magnitude,"integral"),"yes")],
  assign:{visit:literal(false)},selectedInputs:"both",realize:(_f,n,c)=>({n:n.value.value!,source:through(n.value.source,c.value)})}),
 deriveUnary({id:"finding.episode-count",input:named,out:count,requires:[is(slot(named,"visit"),false)],assign:{upperVisit:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value.source}),
 deriveBinary({id:"finding.compared-occurrences",left:comparison,right:named,out:count,assign:{upperVisit:commonFinite("upperVisit","visit",false,true)},selectedInputs:"both",realize:(_f,c,n)=>through(c.value,n.value.source)}),
 deriveUnary({id:"finding.count-without-period",input:count,out:measured,assign:{upperVisit:fromLeft("upperVisit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.count-per-period",left:count,right:originalDenominator,out:measured,assign:{upperVisit:fromLeft("upperVisit")},selectedInputs:"both",realize:(_f,n,p)=>through(n.value,p.value.source)}),
 deriveBinary({id:"finding.recount-in-window",left:named,right:retrospectiveWindow,out:measured,assign:{upperVisit:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>through(n.value.source,p.value)}),
 deriveBinary({id:"finding.threshold-in-window",left:count,right:retrospectiveWindow,out:measured,assign:{upperVisit:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>through(n.value,p.value)}),
 deriveBinary({id:"finding.distributed-threshold",left:distributivePeriod,right:count,out:measured,assign:{upperVisit:fromRight("upperVisit")},selectedInputs:"both",realize:(_f,p,n)=>through(p.value,n.value)}),
 deriveBinary({id:"finding.compared-distribution",left:comparison,right:distributivePeriod,out:frontDistributed,assign:{upperVisit:fromLeft("upperVisit")},selectedInputs:"both",realize:(_f,c,p)=>through(c.value,p.value)}),
 deriveBinary({id:"finding.distribution-selects-count",left:frontDistributed,right:named,out:measured,assign:{upperVisit:commonFinite("upperVisit","visit",false,true)},selectedInputs:"both",realize:(_f,c,n)=>through(c.value,n.value.source)}),
 deriveBinary({id:"finding.measured-by-occurrence",left:predicatedFinding,right:measured,out:observedFinding,assign:{upperVisit:fromRight("upperVisit")},selectedInputs:"both",
  realize:(_f,l,r)=>{const f=l.value,range={start:f.range.start,end:r.value.range.end},text=f.input.slice(range.start,range.end);
   // A code for a bare symptom is not a code for its complete threshold.
   return {origin:f.origin,last:r.value.last,input:f.input,range,normalized:text,observation:r.value.range,argument:{role:AdviceArgumentRole.Condition,text,span:range}};}}),
 // An inclusive ceiling on ordinary "times" alone has no evidence that
 // it measures the finding rather than permissible administrations. A
 // clinical IF, an actual episode noun, or a retrospective observation
 // window supplies that evidence locally; bare "PRN for pain" does not.
 deriveUnary({id:"indication.observed-reason",input:observedFinding,out:nominalFinding,requires:[is(slot(observedFinding,"upperVisit"),false)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value})
]};
