import {boundedPort,declaredLexical,deriveBinary,fromLeft,lexRead,lexicalVocabulary,oneOf,slot,tokenText} from "../../bounded";
import {agree,type Port} from "../../kernel";
import type {sourceOccurrence} from "../../original-source";
import type {TextRange} from "../../../types";
import type {LexToken} from "../../../lexer/token-types";
import {SYMPTOM_ONSET_SUFFIX_PATTERNS} from "../../../hpsg/lexical-classes";
import {resolveActionRelationSurface,relationHasGrammarFeature} from "../../../relation-terminology";
import {clinicalFindingPort,type Finding} from "../finding";
import type {Indication} from "./meaning";
type Physical=ReturnType<typeof sourceOccurrence>;
const wordFields=tokenText<LexToken>("canonical","lower");
// The original circumfix declares WHICH onset ending an introducer can
// govern. "at headache starts" is not licensed by "when headache starts".
const circumfix=SYMPTOM_ONSET_SUFFIX_PATTERNS.map(p=>({...p,selector:p.lead.join(" "),
 conditional:relationHasGrammarFeature(resolveActionRelationSurface(p.lead[0]),"conditionalTail")}));
const types=oneOf(...new Set(circumfix.map(row=>row.selector)));
type Side={selector:string};type Introducer={range:TextRange;conditional:boolean};
const leadRows=circumfix.filter((v,i)=>circumfix.findIndex(other=>other.selector===v.selector)===i);
const leadTable=lexicalVocabulary(leadRows,row=>row.lead,wordFields),endTable=lexicalVocabulary(circumfix,row=>row.suffix,wordFields);
const onsetLead=boundedPort<Side,Introducer>("indication.onset-relation",{selector:types},
 declaredLexical<typeof leadTable,Side,Physical,Introducer>(leadTable,{selector:lexRead("row","selector")},
  {realize:({match,source})=>({range:source.range,conditional:match.row.conditional})},{source:"occurrence"}));
const onsetEnd=boundedPort<Side,Physical>("indication.onset-predicate",{selector:types},
 declaredLexical(endTable,{selector:lexRead("row","selector")},lexRead("source"),{source:"occurrence"}));
const openOnset=boundedPort<Side,{intro:Introducer;finding:Finding}>("indication.onset-open",{selector:types});
export const onsetSources=[onsetLead,onsetEnd];
export function pairedOnset(markedFinding:Port<{},Indication>){return [
 deriveBinary({id:"indication.introduced-finding",left:onsetLead,right:clinicalFindingPort,out:openOnset,assign:{selector:fromLeft("selector")},
   selectedInputs:"both",realize:(_f,l,r)=>({intro:l.value,finding:r.value})}),
 deriveBinary({id:"indication.onset-predication",left:openOnset,right:onsetEnd,out:markedFinding,
   unify:[agree(slot(openOnset,"selector"),slot(onsetEnd,"selector"))],assign:{},
   selectedInputs:"both",realize:(_f,l,r)=>({range:{start:l.value.intro.range.start,end:r.value.range.end},phase:"onset" as const,
     finding:l.value.finding,...(l.value.intro.conditional?{conditional:true as const}:{})})})
];}
