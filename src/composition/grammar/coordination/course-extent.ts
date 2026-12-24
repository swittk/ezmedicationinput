import {occurrenceSource,type CompositionMember,type CompositionProgram} from "../../domain";
import {AdviceArgumentRole as R,EventTiming} from "../../../types";
import {realizeOwnedTime} from "../temporal/owned-time";
import {TimeSlot,type TimeValue} from "../temporal/values";
import type {Expr,Local} from "./realization";

/** A single head may govern a list of measured, timed nominal arguments.
 * The final nominal's original course can modify that coordinated regimen.
 * A fresh finite head, OR, enclosure or already bounded local course ends
 * the shared scope. Only the chosen local tree is visited, once; no history
 * lookup, synthetic Action, quantity transfer or new calendar is involved. */
export function shareFinalCourse(local:Local,p:CompositionProgram):CompositionProgram{
 const term=(e:Expr)=>"members" in e&&e.members.length===1?e.members[0]:undefined;
 const last=p.members[p.members.length-1],nominal=last?.administration?.nominal;
 if(!nominal||last.choice||last.synsem.valence.prn||last.synsem.cont.guard)return p;
 const daughter=last.synsem.valence.temporal?.constraints?.find(c=>c.nominalOwner===nominal&&c.selectedScope==="administration"&&
  c.argument?.role===R.Duration&&c.value.duration!==undefined&&c.sourceRange.end===last.sourceRange.end);
 if(!daughter?.argument)return p;
 const t:TimeValue={range:daughter.sourceRange,slots:TimeSlot.Course,origins:[daughter.argument],schedule:daughter.value,
  daughters:[{value:daughter.value,sourceRange:daughter.sourceRange,argument:daughter.argument}]};
 const participation=new Set<CompositionMember>();
 // Yield only the flat local conjunctive suffix: a hard boundary, explicit
 // grouping or an alternative has no eligible unique source governor.
 function* terms(e:Expr):Generator<CompositionMember>{
  while("left" in e&&(e.marker.kind==="and"||e.marker.listDelimiter)){
   const r=term(e.right);if(!r)return;yield r;e=e.left;
  }
  const first=term(e);if(first)yield first;
 }
 // A list of written dose nouns needs no invented medication verb. Its
 // final duration may govern the contiguous nominal list when it has one
 // original form and no separately stated recipient site. An independent addressed prescription is not evidence
 // for extending that duration to a different recipient.
 let governed=false,nominalList=true;
 for(const m of terms(local.expr)){
  if(!m.administration||m.choice||m.synsem.valence.prn||m.synsem.cont.guard||m.synsem.cont.condition)break;
  const schedule=m.synsem.head.schedule;
  if(m!==last){
   // A course can bound other recurring positions of this regimen, not an
   // already closed set of visits. An order point or specific date remains
   // a point even if it happens to use the same dose form as its successor.
   if(!schedule||schedule.duration!==undefined||schedule.boundsEnd!==undefined||
      schedule.count!==undefined||schedule.countMax!==undefined||schedule.calendarEvents?.length||
      schedule.when?.some(w=>w===EventTiming.Immediate))break;
   if(!(schedule.period||schedule.timeOfDay?.length||schedule.when?.length||
        schedule.dayOfWeek?.length||schedule.dayOfMonth?.length))break;
  }
  if(!m.administration.nominal||m.administration.quantity.unit!==last.administration!.quantity.unit||
    (m!==last&&(m.synsem.valence.site||last.synsem.valence.site))||
    m.synsem.head.route?.code!==last.synsem.head.route?.code)nominalList=false;
  if(m!==last)participation.add(m);
  if(m.administration.owner){governed=true;break;}
 }
 if((!governed&&!nominalList)||!participation.size)return p;
 return {...p,members:p.members.map(m=>participation.has(m)?
  realizeOwnedTime(m,t,occurrenceSource(m.administration!),"administration",{...m.synsem.head.schedule,...t.schedule}):m)};
}
