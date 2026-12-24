import {clockWindowFrames,rangeConnectors,clockWindowHeadPhrases} from "../../../hpsg/lexical-classes.json";
import {RANGE_HEAD_CONNECTORS,intervalOpening,parseClockToken} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import {lexInput} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,oneOf,lexRead,lexCase,lexConst,literal,fromLeft,fromRight,slot} from "../../bounded";
import {originalTokenTuple} from "../../vocabulary";
import {MERIDIEM_TOKENS} from "../../../lexer/clock-reading";
import {agree,is,isOneOf,type Port} from "../../kernel";
import {standingTime,roleEquations} from "./intersection";
import {rangeConnector} from "../quantity/interval";
import {civilHours} from "./clock-domain";
import {TimeSlot,type TimeValue} from "./values";

/** An actual local Clock, before any displacement, inferred daypart or
 * coordination. Its enclosing Time and a range endpoint select the same
 * occurrence. Only the endpoint pair licenses trailing-meridiem sharing. */
export const civilClock=boundedPort<{hour:number},TimeValue>("clock.original-civil-point",{hour:oneOf(...civilHours)});
export const incompleteCivilWindow=boundedPort<{},TimeValue>("clock.incomplete-civil-window",{});
export const civilWindow=boundedPort<{},TimeValue>("clock.closed-civil-window",{});
const ordinary="plain";
const common=new Set(rangeConnectors);
const linkKind=(word:string)=>common.has(word)?ordinary:"paired:"+word;
const pairs=[...clockWindowFrames,...clockWindowHeadPhrases];
const role=oneOf(ordinary,...Array.from(new Set(pairs.map(([,link])=>linkKind(link)))));
type Row={word:string;role:string;parts:readonly string[]};
function originalMarks(id:string,rows:Map<string,Row>){
 const table=lexicalVocabulary<Row,Token>(Array.from(rows.values()),r=>r.parts,tokenText<Token>("grammarText"));
 return boundedPort<{role:string},Source>(id,{role},declaredLexical(table,{role:lexRead("row","role")},lexRead("source"),{source:"occurrence"}));
}
const heads=new Map<string,Row>(),links=new Map<string,Row>();
function add(to:Map<string,Row>,word:string,role:string){
 const key=word+":"+role;if(!to.has(key))to.set(key,{word,role,parts:lexInput(word).map(w=>w.canonical??w.lower)});
}
const commonPaired=new Set(RANGE_HEAD_CONNECTORS.values());
for(const [head,link] of pairs){add(heads,head,ordinary);add(heads,head,linkKind(link));
 if(!common.has(link)&&!commonPaired.has(link))add(links,link,linkKind(link));
}
const head=originalMarks("clock.interval-head",heads),specific=originalMarks("clock.frame-only-separator",links);
const link=boundedPort<{role:string},Source>("clock.interval-separator",{role});
const complete=oneOf(false,true),hourLayout=oneOf(...civilHours);
export const civilWindowEndpoint=boundedPort<{complete:boolean},TimeValue>("clock.located-interval-endpoint",{complete});
const first=boundedPort<{role:string;complete:boolean},TimeValue>("clock.interval-opening",{role,complete});
const last=boundedPort<{role:string;complete:boolean},TimeValue>("clock.governed-interval-end",{role,complete});
// Some numeric ranges are emitted by the stock morphological splitter. A
// trailing meridiem on such an interior scalar is evidence of a written
// time range, not a license to publish that scalar as a standalone Clock.
const clippedTuple=originalTokenTuple<Token,{value:string;hour:number}>(["hour","meridiem"],"annotations","wholeHourOperand");
const clippedMeridiem=boundedPort<{hour:number},Source>("clock.range-final-meridiem",{hour:hourLayout},
 declaredLexical(clippedTuple,{hour:lexRead("row","hour")},lexRead("source"),{source:"occurrence",
  where:lexCase(lexRead("first","derived"),[[true,lexCase(lexRead("last","grammarText"),[...MERIDIEM_TOKENS].map(m=>[m,lexConst(true)] as const),lexConst(false))]],lexConst(false))}));
function reading(t:TimeValue){
 const s=t.lexicalSource!,value=t.schedule.timeOfDay![0];
 // The Clock daughter already owns its value. Use just its genuine original
 // boundary tokens for meridiem and precision, never a textual range scan.
 const marks=parseClockToken(s.first,s.first===s.last?undefined:s.last);
 return {value,secondsSpecified:marks?.secondsSpecified??false,explicitMeridiem:marks?.explicitMeridiem,
  tokens:s.first===s.last?[s.first]:[s.first,s.last]};
}
function windowValue(a:TimeValue,b:TimeValue):TimeValue{
 const end=reading(b),start=intervalOpening(reading(a),end),range={start:a.range.start,end:b.range.end},s=a.lexicalSource!;
 const source={...s,last:b.lexicalSource!.last,range,text:s.input.slice(range.start,range.end)};
 const schedule={clockWindow:{start:start.value,end:end.value,endInclusive:true},sourceRanges:[range]};
 return {lexicalSource:source,range,slots:TimeSlot.Window,schedule,origins:[...a.origins,...b.origins],
  daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:source.text,span:range}}]};
}
function prefix(m:Source,t:TimeValue){return {...t,range:{start:m.range.start,end:t.range.end},origins:[m.first,...t.origins]};}
/** A lexical circumposition licenses a matching separator. An unframed
 * pair can use an actual range connector, never a bare AND, OR or slash. */
function unresolved(start:TimeValue,end:TimeValue):TimeValue{
 const range={start:start.range.start,end:end.range.end},s=start.lexicalSource!;
 const source={...s,last:end.lexicalSource!.last,range,text:s.input.slice(range.start,range.end)};
 const schedule={unresolvedClock:{...range,intervalProof:"clock.underspecified-interval"},sourceRanges:[range]};return {lexicalSource:source,range,slots:TimeSlot.Clock,schedule,
  origins:[...start.origins,...end.origins],daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:source.text,span:range,authoredPhrase:true}}]};
}
export function civilWindowGrammar(at:Port<{kind:import("./intersection").TimingAtom},Source>,whole:Port<{kind:import("./intersection").TimingAtom;hour:number},TimeValue>){
 const opening=civilWindowEndpoint;
 return {lexicalPorts:[head,specific,clippedMeridiem],phraseRules:[
  ...[rangeConnector,specific].map(p=>deriveUnary({id:"clock.range-separator/"+p.id,input:p,out:link,assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,m)=>m.value})),
  deriveUnary({id:"clock.range-endpoint",input:civilClock,out:opening,assign:{complete:literal(true)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"clock.governed-range-endpoint",left:at,right:civilClock,out:opening,assign:{complete:literal(true)},selectedInputs:"both",realize:(_f,h,c)=>{const t=prefix(h.value,c.value);return {...t,daughters:t.daughters?.map(d=>({...d,argument:{...d.argument,relation:AdviceRelation.On}}))};}}),
  deriveUnary({id:"clock.unresolved-hour-opening",input:whole,out:opening,assign:{complete:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"clock.unframed-range-opening",input:opening,out:first,assign:{role:literal(ordinary),complete:fromLeft("complete")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"clock.framed-range-opening",left:head,right:opening,out:first,assign:{role:fromLeft("role"),complete:fromRight("complete")},selectedInputs:"both",realize:(_f,h,c)=>prefix(h.value,c.value)}),
  deriveBinary({id:"clock.endpoint-after-range-separator",left:link,right:civilClock,out:last,assign:{role:fromLeft("role"),complete:literal(true)},selectedInputs:"right",realize:(_f,_l,r)=>r.value}),
  deriveBinary({id:"clock.suffix-meridiem-in-range",left:link,right:clippedMeridiem,out:last,rightRequires:[isOneOf(slot(clippedMeridiem,"hour"),...civilHours.slice(1,13))],assign:{role:fromLeft("role"),complete:literal(false)},selectedInputs:"right",realize:(_f,_l,h)=>{
    const s=h.value;return {lexicalSource:s,range:s.range,slots:TimeSlot.Clock,schedule:{unresolvedClock:s.range,sourceRanges:[s.range]},origins:[s.first,s.last]};
  }}),
  deriveBinary({id:"clock.underspecified-interval",left:first,right:last,out:incompleteCivilWindow,leftRequires:[is(slot(first,"complete"),false)],
   unify:[agree(slot(first,"role"),slot(last,"role"))],assign:{},selectedInputs:"both",realize:(_f,l,r)=>unresolved(l.value,r.value)}),
  deriveBinary({id:"clock.closed-interval",left:first,right:last,out:civilWindow,leftRequires:[is(slot(first,"complete"),true)],rightRequires:[is(slot(last,"complete"),true)],unify:[agree(slot(first,"role"),slot(last,"role"))],assign:{},selectedInputs:"both",realize:(_f,l,r)=>windowValue(l.value,r.value)}),
  ...[civilWindow,incompleteCivilWindow].map(w=>deriveUnary({id:w===civilWindow?"clock.interval-position-role":"clock.underspecified-position-role",input:w,out:standingTime,assign:roleEquations(k=>literal(k==="position")),selectedInputs:"left",realize:(_f,t)=>t.value})),
 ]};
}
