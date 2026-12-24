import {boundedPort,deriveUnary,deriveBinary,slot,literal} from '../../bounded';
import {is,type Port} from '../../kernel';
import type {CompositionProgram} from '../../domain';
import type {CanonicalBoundary} from '../../../canonical/course';
import {getRegisteredSigLocalizations,resolveCourseLanguage} from '../../../localization-registry';
import {selectDoseFreeWindow,singleProhibition,remainingInterval,sourceSignedWindow as negative,type SignedWindow as Exclusion} from './dose-free-window';
import {TimeSlot,timeSlots} from './values';
import {wholeDoseProhibition} from './course-exclusion';
import type {Window} from './origin-heading';
import type {SignedAction} from '../directive-scope/signed-result';
import {completeCourse,completedUtterance,hardBoundaryPort,pendingProgramBoundary} from '../program/completion';
import {appendAtPhase,refineTerminalCourse} from '../program/sequence';
import {clinicalSourceRegion} from '../program/source-region';
const closed=boundedPort<{},Exclusion>('phase.closed-original-dose-free-window',{}),
 leading=boundedPort<{},Exclusion>('phase.initial-dose-free-window',{}), initialResult=boundedPort<{},CompositionProgram>('phase.initial-exclusion-course',{});
function selected(a:SignedAction,w:Window):Exclusion{
 const range={start:w.start.source.range.start,end:w.end.source.range.end};
 const i18n:Record<string,string>={};for(const loc of getRegisteredSigLocalizations()){
  const words=resolveCourseLanguage(loc.locale),describe=(p:CanonicalBoundary)=>{const q=p.displacement!,n=q.value!,unit=q.code??q.unit!;
   const anchor=p.anchor==='treatment-day-start'?words.treatmentDayStart:words.treatmentStart;
   return n===0?anchor:p.anchor==='treatment-start'?words.afterTreatmentStart(n+' '+(words.timeUnit(unit,n)??unit)):words.relativeEvent(n+' '+(words.timeUnit(unit,n)??unit),anchor,false);};
  i18n[loc.locale]=words.calendarWindow(describe(w.start.boundary),describe(w.end.boundary));
 }
 return {action:selectDoseFreeWindow(a,w.start.source.input,range,i18n,"treatment-window"),w};
}
function cmp(a?:CanonicalBoundary,b?:CanonicalBoundary){
 if(!a||!b||a.anchor!==b.anchor||a.displacementRange||b.displacementRange)return;
 const x=a.displacement,y=b.displacement;
 if(!x||!y||x.value===undefined||y.value===undefined||x.comparator||y.comparator||x.value!==0&&y.value!==0&&(x.code??x.unit)!==(y.code??y.unit))return;
 return x.value-y.value;
}
function restrict(p:CompositionProgram,e:Exclusion,first:boolean){
 const {start,end}=e.w,key=e.action.frame.span;
 const change=(group:CompositionProgram):CompositionProgram=>({...group,members:group.members.map(m=>{if(!m.administration)return m;
  const s=m.synsem,a=s.cont.clinicalAdjunct,cut=remainingInterval(a?.courseStart,a?.courseEnd,start.boundary,end.boundary,cmp);
  if(cut==="unchanged")return m;
  const sch=s.head.schedule,activeStart=a?.courseStart,activeEnd=a?.courseEnd;
  // A stable civil appointment can be intersected with a known original
  // edge. An elapsed cadence, finite allowance or opposite origin cannot
  // be restarted at the end of a blackout. An interior hole needs two
  // intervals, so keep it provisional on this representation.
  if(sch&&activeStart&&activeEnd&&(sch.timeOfDay?.length||sch.when?.length)&&!sch.unresolvedClock&&
    !(timeSlots(sch)&~(TimeSlot.Cadence|TimeSlot.Clock|TimeSlot.Anchor))&&(!sch.period||sch.period===1&&sch.periodUnit==='d')){
   const edge=cut==="startAfter"?{courseStart:end.boundary}:cut==="endBefore"?{courseEnd:start.boundary}:undefined;
   if(edge)return {...m,synsem:{...s,cont:{...s.cont,clinicalAdjunct:{...a!,...edge,localRanges:[...a!.localRanges,key],
    evidence:[...a!.evidence,{kind:'calendar-exclusion' as const,rule:'phase.select-original-dose-free-window',ranges:[key]}]}}}};
  }
  // A positive interval that is only partly known cannot authorize a visit
  // inside a real medication-free interval. Preserve its original operands.
  return {...m,synsem:{...s,valence:{...s.valence,unresolvedAdministrationScope:'adjacent' as const}}};
 })});
 const next=first?change(p):refineTerminalCourse(p,change);
 return first?appendAtPhase(singleProhibition(e.action),next,{kind:'independent',sourceRange:key},[e.w],true):appendAtPhase(next,singleProhibition(e.action),{kind:'independent',sourceRange:key},[e.w],true);
}
export function explicitGapRules(w:Port<{heading:boolean},Window>){
 const endings=(n:typeof negative)=>[
 deriveUnary({id:'phase.only-dose-free-window/'+n.id,input:n,out:completedUtterance,atStart:true,atEnd:true,assign:{},selectedInputs:'left',realize:(_f,e)=>singleProhibition(e.value.action)}),
 deriveBinary({id:'phase.honor-final-dose-free-window/'+n.id,left:pendingProgramBoundary,right:n,out:completedUtterance,atEnd:true,assign:{},selectedInputs:'both',realize:(_f,p,e)=>restrict(p.value.previous,e.value,false)})];
 return [
 deriveBinary({id:'phase.select-original-dose-free-window',left:wholeDoseProhibition,right:w,out:negative,rightRequires:[is(slot(w,'heading'),false)],fromRegion:clinicalSourceRegion.through,assign:{},selectedInputs:'both',realize:(_f,a,g)=>selected(a.value,g.value)}),
 deriveBinary({id:'phase.stop-original-dose-free-window',left:negative,right:hardBoundaryPort,out:closed,assign:{},selectedInputs:'left',realize:(_f,e)=>e.value}),
 ...endings(negative),...endings(closed),
 deriveUnary({id:'phase.initial-dose-free-window',input:closed,out:leading,atStart:true,assign:{},selectedInputs:'left',realize:(_f,e)=>e.value}),
 deriveBinary({id:'phase.honor-initial-dose-free-window',left:leading,right:completeCourse,out:initialResult,atStart:true,assign:{},selectedInputs:'both',realize:(_f,e,p)=>restrict(p.value,e.value,true)}),
 deriveUnary({id:'phase.closes-initial-exclusion-course',input:initialResult,out:completedUtterance,atEnd:true,assign:{},selectedInputs:'left',realize:(_f,p)=>p.value}),
 deriveBinary({id:'phase.full-stop-after-initial-exclusion',left:initialResult,right:hardBoundaryPort,out:completedUtterance,atEnd:true,rightRequires:[is(slot(hardBoundaryPort,'kind'),'sentence')],assign:{},selectedInputs:'left',realize:(_f,p)=>p.value})
];}
