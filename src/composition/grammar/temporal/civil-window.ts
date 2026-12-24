import {clockWindowFrames,rangeConnectors,clockWindowHeadPhrases} from "../../../hpsg/lexical-classes.json";
import {RANGE_HEAD_CONNECTORS,intervalOpening,parseClockToken} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole} from "../../../types";
import {lexInput} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,oneOf,lexRead,literal,fromLeft,slot} from "../../bounded";
import {agree,type Port} from "../../kernel";
import {standingTime,roleEquations} from "./intersection";
import {rangeConnector} from "../quantity/interval";
import {civilHours} from "./clock-domain";
import {TimeSlot,type TimeValue} from "./values";

/** An actual local Clock, before any displacement, inferred daypart or
 * coordination. Its enclosing Time and a range endpoint select the same
 * occurrence. Only the endpoint pair licenses trailing-meridiem sharing. */
export const civilClock=boundedPort<{hour:number},TimeValue>("clock.original-civil-point",{hour:oneOf(...civilHours)});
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
const first=boundedPort<{role:string},TimeValue>("clock.interval-opening",{role});
const last=boundedPort<{role:string},TimeValue>("clock.governed-interval-end",{role});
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
export function civilWindowGrammar(at:Port<{kind:import("./intersection").TimingAtom},Source>){
 const opening=boundedPort<{},TimeValue>("clock.located-interval-endpoint",{});
 return {lexicalPorts:[head,specific],phraseRules:[
  ...[rangeConnector,specific].map(p=>deriveUnary({id:"clock.range-separator/"+p.id,input:p,out:link,assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,m)=>m.value})),
  deriveUnary({id:"clock.range-endpoint",input:civilClock,out:opening,assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"clock.governed-range-endpoint",left:at,right:civilClock,out:opening,assign:{},selectedInputs:"both",realize:(_f,h,c)=>prefix(h.value,c.value)}),
  deriveUnary({id:"clock.unframed-range-opening",input:opening,out:first,assign:{role:literal(ordinary)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"clock.framed-range-opening",left:head,right:opening,out:first,assign:{role:fromLeft("role")},selectedInputs:"both",realize:(_f,h,c)=>prefix(h.value,c.value)}),
  deriveBinary({id:"clock.endpoint-after-range-separator",left:link,right:civilClock,out:last,assign:{role:fromLeft("role")},selectedInputs:"right",realize:(_f,_l,r)=>r.value}),
  deriveBinary({id:"clock.closed-interval",left:first,right:last,out:civilWindow,unify:[agree(slot(first,"role"),slot(last,"role"))],assign:{},selectedInputs:"both",realize:(_f,l,r)=>windowValue(l.value,r.value)}),
  deriveUnary({id:"clock.interval-position-role",input:civilWindow,out:standingTime,assign:roleEquations(k=>literal(k==="position")),selectedInputs:"left",realize:(_f,w)=>w.value}),
 ]};
}
