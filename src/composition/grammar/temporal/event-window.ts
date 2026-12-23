import {stockWindowSurfaces,type NamedWindowSurface} from "../../../locales/administration-window-surfaces";
import type {CompositionMember,ControlMarker} from "../../domain";
import type {HpsgDoseFeature} from "../../../hpsg/signature";
import {AdviceArgumentRole,AdviceForce,AdvicePolarity,FhirPeriodUnit} from "../../../types";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,deriveBinary,lexicalVocabulary,tokenText,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import type {TimingAtom} from "./intersection";
import {selectedUnion} from "./intersection";
import {timeSlots,TimeSlot,type TimeValue} from "./values";

export const originalWindow=boundedPort<{},TimeValue>("event.original-daily-window",{},declaredLexical(
 lexicalVocabulary<NamedWindowSurface,Token>(stockWindowSurfaces,r=>r.parts,tokenText<Token>("lower")),{}, {realize:({match,source})=>{
  const s=source as Source,range=s.range,schedule={eventWindow:match.row.window,sourceRanges:[range]};
  return {lexicalSource:s,range,slots:TimeSlot.Window,schedule,origins:[s.first,s.last],
   daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:s.text,span:range}}]};
 }},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
/** The interval is a restriction on genuine cadence, never a punctual Wake
 * event or a source of frequency. Its exterior position slot cannot then
 * be independently reused for a competing explicit clock. */
export function eventWindowRules(time:Port<{kind:TimingAtom},TimeValue>){
 const cadence=[is(slot(time,"kind"),"cadence")],assign={kind:literal("anchored-cadence")};
 return [deriveBinary({id:"event.cadence-in-daily-window",left:time,right:originalWindow,out:time,leftRequires:cadence,assign,
   selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)}),
  deriveBinary({id:"event.daily-window-for-cadence",left:originalWindow,right:time,out:time,rightRequires:cadence,assign,
   selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})];
}

function ordinaryAmount(d:HpsgDoseFeature){
 return d.value!==undefined&&d.value>0&&!!d.unit&&!d.range&&!d.comparator&&!d.defaulted&&!d.defaultedUnit&&
  !d.clinicalQuantity&&!d.divisionCount&&!d.divisionInstruction&&!d.allocation&&!d.actionBinding?.preparation;
}
/** The first event of a named daily window denotes the same visit as the
 * authored origin, but only when the successor is an unheaded repetition
 * of that original amount. Two independent administrations are not equal
 * merely because their clocks/quantities look alike. This is a selected
 * positive transition's link geometry, not a new grammar route or scheduler.
 * Both distinct quantity and Time daughters remain on the selected proof. */
export function sharedDailyOrigin(a:CompositionMember,b:CompositionMember,m:ControlMarker):CompositionMember|undefined{
 const first=a.administration,next=b.administration,nominal=next?.nominal,owner=first?.owner;
 if(m.kind!=="then"||!first||!next||!owner||!nominal||a.choice||b.choice||
   owner.force!==AdviceForce.Sequence||owner.polarity===AdvicePolarity.Negate||
   !ordinaryAmount(first.quantity)||!ordinaryAmount(next.quantity)||
   first.quantity.unit!==next.quantity.unit||first.quantity.value!==next.quantity.value)return;
 const x=a.synsem,y=b.synsem,left=x.head.schedule,right=y.head.schedule,win=right?.eventWindow;
 if(!left||!right||!win||win.start===win.end||timeSlots(left)!==TimeSlot.Anchor||
   left.when?.length!==1||left.when[0]!==win.start||left.offset!==undefined||left.offsetMin!==undefined||
   left.offsetMax!==undefined||left.activityTiming?.length||left.eventAlternatives?.length||
   timeSlots(right)!==(TimeSlot.Cadence|TimeSlot.Window)||right.clockWindow||!right.period||
   right.periodMax!==undefined||right.frequency!==undefined||right.frequencyMax!==undefined||
   (right.periodUnit!==FhirPeriodUnit.Hour&&right.periodUnit!==FhirPeriodUnit.Minute&&right.periodUnit!==FhirPeriodUnit.Second))return;
 if(x.head.method?.actionOwner!==owner||y.head.method||y.head.route||y.valence.site||
   x.valence.instructionActions?.length!==1||y.valence.instructionActions?.length||
   x.valence.prn||y.valence.prn||x.cont.guard||y.cont.guard||x.cont.clinicalAdjunct||y.cont.clinicalAdjunct||
   x.cont.regimenAdjustment||y.cont.regimenAdjustment||x.cont.scopedAdministrations?.length||y.cont.scopedAdministrations?.length)return;
 const l=x.valence.temporal?.constraints,r=y.valence.temporal?.constraints;
 if(l?.length!==1||l[0].owner!==owner||l[0].selectedScope!=="administration"||l[0].value.when?.[0]!==win.start||
   l[0].sourceRange.end>m.sourceRange.start||!nominal.span||nominal.span.start<m.sourceRange.end||!r?.length)return;
 let cadence=false,window=false;
 for(const c of r){
  if(c.nominalOwner!==nominal||c.selectedScope!=="administration"||c.sourceRange.start<nominal.span.end)return;
  if(c.value.eventWindow===win)window=true;
  if(c.value.period===right.period&&c.value.periodUnit===right.periodUnit)cadence=true;
 }
 if(!cadence||!window)return;
 const sourceRange={start:a.sourceRange.start,end:b.sourceRange.end};
 const aSpan=a.tokenSpans?.[0],bSpan=b.tokenSpans?.[b.tokenSpans.length-1];
 return {...a,key:[a,m,b],sourceRange,tokenSpans:aSpan&&bSpan?[{start:aSpan.start,end:bSpan.end}]:undefined,
  synsem:{...x,head:{...x.head,schedule:{...right,sourceRanges:[...left.sourceRanges??[],...right.sourceRanges??[]]}},
   valence:{...x.valence,nominalArgument:nominal,temporal:{...x.valence.temporal,constraints:[...l,...r]}}}};
}
