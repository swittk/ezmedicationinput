import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,lexRead,oneOf,slot} from "../../bounded";
import {agree,is} from "../../kernel";
import {lexicalVocabulary,tokenText} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {Division} from "./numeric-values";
import {positiveCardinal} from "../temporal/certified";
import {DOSE_DIVISION_LEADS,DOSE_DIVISION_MODIFIERS,DOSE_DIVISION_PARTICIPLES,FREQUENCY_ALTERNATIVE_CONNECTORS,RANGE_CONNECTORS,RANGE_HEAD_CONNECTORS} from "../../../hpsg/lexical-classes";
type Empty=Record<never,never>;
interface Row{readonly words:readonly string[];readonly frame:string}
const heads:Row[]=[],tails:Row[]=[],frames=new Set<string>();
for(const [word,f] of DOSE_DIVISION_LEADS){
 const frame=JSON.stringify([...f.nouns].sort());
 if(f.connectors)for(const k of f.connectors)heads.push({words:[word,k],frame});else heads.push({words:[word],frame});
 if(frames.has(frame))continue;frames.add(frame);
 for(const n of f.nouns)for(const modifier of ["",...DOSE_DIVISION_MODIFIERS])for(const part of ["",...DOSE_DIVISION_PARTICIPLES])
  tails.push({frame,words:[modifier,part,n].filter(Boolean)});
}
const frameDomain=oneOf(...frames),layout={frame:frameDomain},keys=tokenText<Token>("grammarText","canonical","lower");
function marking(id:string,rows:Row[]){
 const v=lexicalVocabulary<Row,Token>(rows,r=>r.words,keys);
 return boundedPort<{frame:string},Source>(id,layout,declaredLexical(v,{frame:lexRead("row","frame")},lexRead("source"),{source:"occurrence"}));
}
const start=marking("division.governor",heads),end=marking("division.classifier",tails);
function terminals(id:string,words:ReadonlySet<string>){
 const v=lexicalVocabulary<string,Token>([...words],r=>[r],keys);
 return boundedPort<Empty,Source>(id,{},declaredLexical(v,{},lexRead("source"),{source:"occurrence"}));
}
const choices=terminals("division.alternative",new Set([...FREQUENCY_ALTERNATIVE_CONNECTORS,...RANGE_CONNECTORS]));
function span(a:Source,b:Source):Source{
 const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,get text(){return a.input.slice(range.start,range.end)}};
}
const number=boundedPort<Empty,Division>("division.positive-cardinality",{});
const marked=boundedPort<Empty,Source>("division.marked-alternative",{});
const headed=boundedPort<{frame:string},Division>("division.governed-cardinality",layout);
export const divisor=boundedPort<Empty,Division>("quantity.original-cardinality",{});
const original=positiveCardinal;
const isCount=is(slot(original,"integer"),true),point=is(slot(original,"precision"),"point");
const rangePairs=[...RANGE_HEAD_CONNECTORS];
const rangeHeads=rangePairs.map(([lead,close])=>{const left=terminals("division.range-lead/"+lead,new Set([lead])),right=terminals("division.range-pair/"+lead,new Set([close]));
 const pending=boundedPort<Empty,Source>("division.range-from/"+lead,{}),to=boundedPort<Empty,Source>("division.range-through/"+lead,{});
 return {lexical:[left,right],rules:[
 deriveBinary({id:"division.range-start/"+lead,left,right:original,out:pending,rightRequires:[point,isCount],assign:{},selectedInputs:"both",realize:(_f,a,n)=>span(a.value,n.value.source)}),
 deriveBinary({id:"division.range-end/"+lead,left:right,right:original,out:to,rightRequires:[point,isCount],assign:{},selectedInputs:"both",realize:(_f,a,n)=>span(a.value,n.value.source)}),
 deriveBinary({id:"division.paired-original-range/"+lead,left:pending,right:to,out:number,assign:{},selectedInputs:"both",realize:(_f,a,b)=>({source:span(a.value,b.value)})})]};
});
const pairRules:GrammarFamily["phraseRules"][number][]=[],terms=[start,end];
const pairedTerms:GrammarFamily["lexicalPorts"][number][]=[];
for(const h of rangeHeads){pairRules.push(...h.rules);pairedTerms.push(...h.lexical);}
export const divisorGrammar:GrammarFamily={lexicalPorts:[...terms,choices,...pairedTerms],phraseRules:[
 deriveUnary({id:"division.original-integer",input:original,out:number,requires:[isCount],assign:{},selectedInputs:"left",realize:(_f,x)=>({source:x.value.source,count:x.value.high===undefined?x.value.n:undefined})}),
 deriveBinary({id:"division.mark-second-cardinal",left:choices,right:original,out:marked,rightRequires:[point,isCount],assign:{},selectedInputs:"both",realize:(_f,a,n)=>span(a.value,n.value.source)}),
 deriveBinary({id:"division.unresolved-choice",left:original,right:marked,out:number,leftRequires:[point,isCount],assign:{},selectedInputs:"both",realize:(_f,n,m)=>({source:span(n.value.source,m.value)})}),
 ...pairRules,
 deriveBinary({id:"division.select-cardinal",left:start,right:number,out:headed,assign:{frame:fromLeft("frame")},selectedInputs:"both",realize:(_f,h,n)=>({source:span(h.value,n.value.source),count:n.value.count})}),
 deriveBinary({id:"division.discharge-classifier",left:headed,right:end,out:divisor,unify:[agree(slot(headed,"frame"),slot(end,"frame"))],assign:{},selectedInputs:"both",realize:(_f,h,e)=>({source:span(h.value.source,e.value),count:h.value.count})})
]};
