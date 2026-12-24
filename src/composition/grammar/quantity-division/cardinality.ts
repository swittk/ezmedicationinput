import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexRead,oneOf,slot,literal} from "../../bounded";
import {agree,is} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {lexicalVocabulary,tokenText} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {Division} from "./numeric-values";
import {magnitude} from "../quantity/magnitude";
import {DOSE_DIVISION_LEADS,DOSE_DIVISION_MODIFIERS,DOSE_DIVISION_PARTICIPLES,FREQUENCY_ALTERNATIVE_CONNECTORS} from "../../../hpsg/lexical-classes";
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
function marking(id:string,rows:Row[],surface=false,normalizedAlias=false){
 const terms=rows.map(r=>({...r,text:r.words.join(" ")}));
 const v=lexicalVocabulary<typeof terms[number],Token>(terms,r=>r.words,surface?tokenText<Token>("lower"):keys);
 return boundedPort<{frame:string},Source>(id,layout,declaredLexical(v,{frame:lexRead("row","frame")},lexRead("source"),
   {source:"occurrence",...(normalizedAlias?{spelling:literalSpelling({text:["text"],mode:"optional-whitespace",caseFold:true,comparison:"different"})}:{})}));
}
// A registered word may also carry an unrelated Action reading (Thai แบ่ง).
// Its exact authored governor remains legal. A genuine translated alias may
// still use the semantic token; the same spelling need not issue both seeds.
const written=marking("division.written-governor",heads,true),alias=marking("division.normalized-governor",heads,false,true);
const start=boundedPort<{frame:string},Source>("division.governor",layout),end=marking("division.classifier",tails);
function terminals(id:string,words:ReadonlySet<string>){
 const v=lexicalVocabulary<string,Token>([...words],r=>[r],keys);
 return boundedPort<Empty,Source>(id,{},declaredLexical(v,{},lexRead("source"),{source:"occurrence"}));
}
const choices=terminals("division.alternative",FREQUENCY_ALTERNATIVE_CONNECTORS);
function span(a:Source,b:Source):Source{
 const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,get text(){return a.input.slice(range.start,range.end)}};
}
const precision=oneOf("point","range"), cardinality={precision};type Card={readonly precision:"point"|"range"};
const number=boundedPort<Card,Division>("division.positive-cardinality",cardinality);
const marked=boundedPort<Empty,{source:Source;count:number}>("division.marked-alternative",{});
const headed=boundedPort<{frame:string}&Card,Division>("division.governed-cardinality",{...layout,...cardinality});
export const divisor=boundedPort<Card,Division>("quantity.original-cardinality",cardinality);
const cardinal=[is(slot(magnitude,"positive"),true),is(slot(magnitude,"integral"),"yes")],one=[...cardinal,is(slot(magnitude,"precision"),"point")];
export const divisorGrammar:GrammarFamily={lexicalPorts:[written,alias,end,choices],phraseRules:[
 ...[written,alias].map(input=>deriveUnary({id:"division.admit/"+input.id,input,out:start,assign:{frame:fromLeft("frame")},selectedInputs:"left",realize:(_f,w)=>w.value})),
 deriveUnary({id:"division.original-integer",input:magnitude,out:number,requires:cardinal,assign:{precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,x)=>({source:x.value.source,count:x.value.value,...(x.value.range?{uncertain:{kind:"range" as const,first:x.value.range.low,second:x.value.range.high}}:{})})}),
 deriveBinary({id:"division.mark-second-cardinal",left:choices,right:magnitude,out:marked,rightRequires:one,assign:{},selectedInputs:"both",realize:(_f,a,n)=>({source:span(a.value,n.value.source),count:n.value.value!})}),
 deriveBinary({id:"division.unresolved-choice",left:magnitude,right:marked,out:number,leftRequires:one,assign:{precision:literal("range")},selectedInputs:"both",realize:(_f,n,m)=>({source:span(n.value.source,m.value.source),uncertain:{kind:"choice" as const,first:n.value.value!,second:m.value.count}})}),
 deriveBinary({id:"division.select-cardinal",left:start,right:number,out:headed,assign:{frame:fromLeft("frame"),precision:fromRight("precision")},selectedInputs:"both",realize:(_f,h,n)=>({...n.value,source:span(h.value,n.value.source)})}),
 deriveBinary({id:"division.discharge-classifier",left:headed,right:end,out:divisor,unify:[agree(slot(headed,"frame"),slot(end,"frame"))],assign:{precision:fromLeft("precision")},selectedInputs:"both",realize:(_f,h,e)=>({...h.value,source:span(h.value.source,e.value)})})
]};
