import {sectionDomain,nextSection,nextHeading,type TreatmentPoint} from "./section-domain";
export type {TreatmentPoint} from "./section-domain";
import {explicitGapRules} from "./origin-gap";
/** A named treatment origin can be displaced by an authored Time measure.
 * A From/Until pair scopes the measured members in its own headed section;
 * neither endpoint creates a visit. */
import {boundedPort,deriveUnary,deriveBinary,literal,fromLeft,fromRight,slot,oneOf} from "../../bounded";
import {sourceRegion,is,isOneOf,type Port} from "../../kernel";
import type {CanonicalBoundary} from "../../../canonical/course";
import type {CompositionProgram} from "../../domain";
import type {Source} from "../action/terms";
import {eventGovernor} from "./events";
import {measuredDuration} from "./period-port";
import {until} from "./event-course-boundary";
import {hardBoundaryPort,completeCourse,positiveLocalTerm} from "../program/completion";
import {sentenceStopPort} from "../program/terminal";
import {appendGroup} from "../program/sequence";
import {clinicalSourceRegion} from "../program/source-region";
import type {Token} from "../../../parser-state";
import type {PhaseOrigin} from "./phase-reference";
type Ref={anchor:PhaseOrigin;source:Source};
const heads={heading:oneOf(false,true)},point=boundedPort<{heading:boolean},TreatmentPoint>("phase.original-treatment-point",heads),
 after=boundedPort<{heading:boolean},TreatmentPoint>("phase.after-original-point",heads),
 offset=boundedPort<{heading:boolean},TreatmentPoint>("phase.displaced-treatment-point",heads),
 end=boundedPort<{heading:boolean},TreatmentPoint>("phase.window-heading-end",heads);
export const originalTreatmentStart=boundedPort<{displaced:boolean},TreatmentPoint>("phase.window-start",{displaced:oneOf(false,true)});
export type Window={start:TreatmentPoint;end:TreatmentPoint};
const window=boundedPort<{heading:boolean},Window>("phase.original-bounded-heading",heads);

const sectionMember=boundedPort<{},CompositionProgram>("phase.original-local-section-member",{});

function extent(l:Source,r:Source):Source{const range={start:l.range.start,end:r.range.end};return {...l,last:r.last,range,text:l.input.slice(range.start,range.end)};}
/** Intersect two approved endpoints only on the same real origin and scale.
 * Civil days and elapsed hours need not agree across a UTC-offset change.
 * A coded-event cutoff is not interchangeable with an order-relative instant. */
function restricted(outer:CanonicalBoundary,inner:CanonicalBoundary|undefined,start:boolean){
 if(!inner)return outer;
 const l=outer.displacement,r=inner.displacement;
 if(outer.anchor!==inner.anchor||!l||!r||l.value===undefined||r.value===undefined||l.comparator||r.comparator||
    l.value!==0&&r.value!==0&&(l.code??l.unit)!==(r.code??r.unit))return undefined;
 return (start?r.value>=l.value:r.value<=l.value)?inner:outer;
}
function scoped(w:{start:TreatmentPoint;end?:TreatmentPoint;source:Source},p:CompositionProgram):CompositionProgram{
 const range=w.source.range;
 return {key:[w,p],members:p.members.map(m=>{const s=m.synsem,c=s.cont,a=c.clinicalAdjunct;
  const start=restricted(w.start.boundary,a?.courseStart,true),end=w.end?restricted(w.end.boundary,a?.courseEnd,false):a?.courseEnd;
  return {...m,synsem:{...s,...(!start||(w.end&&!end)?{valence:{...s.valence,unresolvedAdministrationScope:"adjacent" as const}}:{}),cont:{...c,clinicalAdjunct:{...a,courseStart:start??a?.courseStart,courseEnd:end??a?.courseEnd,
   localRanges:[...a?.localRanges??[],range],evidence:[...a?.evidence??[],{rule:"phase.bounded-heading",kind:"course-boundary" as const,ranges:[range]}]}}}};
 }),links:p.links};
}
export function treatmentSectionRules(names:Port<{anchor:PhaseOrigin;heading:boolean},Ref>,heading:typeof names,from:Port<{},Source>,onwardHeading:Port<{heading:boolean;needsStart:boolean},Source>,indexHeadingDelimiter:Port<{},Source>){
 // The selected final treatment-origin heading includes its own original
 // colon. Its end starts the body; a semicolon between administrations is
 // not a new header. A later real heading or sentence ends that permission.
 const sentenceRegion=sourceRegion(sentenceStopPort).withEnds(nextSection),bodyRegion=sentenceRegion.withStartsAfter(heading,indexHeadingDelimiter,onwardHeading);
 const group=boundedPort<{},CompositionProgram>("phase.bounded-treatment-section",{}),
  continued=boundedPort<{},{program:CompositionProgram;delimiter:Token}>("phase.continued-treatment-section",{});
 return [nextHeading(from),...explicitGapRules(window),
 ...[names,heading].map(input=>deriveUnary({id:"phase.original-point/"+input.id,input,out:point,requires:[isOneOf(slot(input,"anchor"),"treatment-start","treatment-day-start")],assign:{heading:fromLeft("heading")},selectedInputs:"left",realize:(_f,n)=>({boundary:{anchor:n.value.anchor,displacement:{value:0,unit:'d',code:'d',system:'http://unitsofmeasure.org'}},source:n.value.source})})),
 deriveBinary({id:"phase.after-original-point",left:eventGovernor,right:point,out:after,leftRequires:[is(slot(eventGovernor,"physicalRelation"),"after")],assign:{heading:fromRight("heading")},selectedInputs:"both",realize:(_f,h,n)=>({...n.value,source:extent(h.value.source,n.value.source)})}),
 deriveBinary({id:"phase.measure-original-displacement",left:measuredDuration,right:after,out:offset,leftRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{heading:fromRight("heading")},selectedInputs:"both",realize:(_f,m,a)=>{
 const v=m.value.magnitude!;return {source:extent(v.source,a.value.source),boundary:{...a.value.boundary,displacement:{value:v.value,code:v.unit,unit:v.unit,system:"http://unitsofmeasure.org"}}};}}),
 ...[point,offset].map(n=>
 deriveBinary({id:"phase.window-start/"+n.id,left:from,right:n,out:originalTreatmentStart,rightRequires:[is(slot(n,"heading"),false)],assign:{displaced:literal(n===offset)},selectedInputs:"both",realize:(_f,h,p)=>({...p.value,source:extent(h.value,p.value.source)})})),
 ...[point,offset].map(n=>deriveBinary({id:"phase.window-end/"+n.id,left:until,right:n,out:end,assign:{heading:fromRight("heading")},selectedInputs:"both",realize:(_f,h,p)=>({...p.value,source:extent(h.value,p.value.source)})})),
 deriveBinary({id:"phase.bounded-heading",left:originalTreatmentStart,right:end,out:window,assign:{heading:fromRight("heading")},selectedInputs:"both",realize:(_f,l,r)=>({start:l.value,end:r.value})}),
 deriveUnary({id:"phase.named-section-domain",input:window,out:sectionDomain,requires:[is(slot(window,"heading"),true)],assign:{},selectedInputs:"left",realize:(_f,w)=>({...w.value,source:extent(w.value.start.source,w.value.end.source)})}),
 deriveUnary({id:"phase.first-section-member",input:positiveLocalTerm,out:group,fromRegion:bodyRegion.prefix,assign:{},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveBinary({id:"phase.semicolon-in-section",left:group,right:hardBoundaryPort,out:continued,rightRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"both",realize:(_f,g,d)=>({program:g.value,delimiter:d.value})}),
 // After a semicolon the local prescription ends at its actual physical
 // clause boundary. Earlier prefix fragments cannot complete this return.
 deriveUnary({id:"phase.completed-local-section-member",input:positiveLocalTerm,out:sectionMember,fromRegion:clinicalSourceRegion.suffix,assign:{},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveBinary({id:"phase.extend-authored-section",left:continued,right:sectionMember,out:group,fromRegion:bodyRegion.prefix,assign:{},selectedInputs:"both",realize:(_f,l,r)=>{
 const g=l.value,d=g.delimiter;return appendGroup(g.program,r.value,{kind:"coordination",sourceRange:{start:d.sourceStart,end:d.sourceEnd}},[d]);}}),
 deriveBinary({id:"phase.closed-authored-section",left:sectionDomain,right:group,out:completeCourse,fromRegion:sentenceRegion.suffix,assign:{tail:literal("group")},selectedInputs:"both",realize:(_f,w,g)=>scoped(w.value,g.value)})
];}
