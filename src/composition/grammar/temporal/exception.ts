import {fromLeft} from "../../bounded";
import {roleEquations} from "./role-layout";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexRead,literal,oneOf,slot} from "../../bounded";
import {is,requiresComplement,type Port} from "../../kernel";
import {CALENDAR_EXCLUSION_TOKENS} from "../../../hpsg/lexical-classes";
import {activityDayAdjuncts} from "../../../hpsg/lexical-classes.json";
import type {Source} from "../action/terms";
import {TimeSlot,type TimeValue} from "./values";
import {openPostposedTime,standingTime,selectedUnion,type TimingAtom,type Occupancy} from "./intersection";
import {clinicalSourceRegion} from "../program/source-region";
import {wordTable} from "./word-ports";
// Original operators can also be supplied by a registered lexeme normalization.
// A following actual civil position is mandatory: an Except-if clause isn't a date.
const forms=new Set(CALENDAR_EXCLUSION_TOKENS);
for(const frame of activityDayAdjuncts.frames)if(frame.exclude&&frame.parts.length===1)forms.add(frame.parts[0]);
const table=wordTable([...forms],s=>s);
export const calendarExceptionHead=requiresComplement(boundedPort<{},Source>("calendar.exception-governor",{},
 declaredLexical<typeof table,{},Source,Source>(table,{},lexRead("source"),{source:"occurrence"})));
export const calendarOperands=boundedPort<{kind:TimingAtom},TimeValue>("calendar.restrictable-positions",{kind:oneOf("date-event","weekday")});
export const fencedCalendarOperands=boundedPort<{kind:TimingAtom},TimeValue>("calendar.right-bound-positions",{kind:oneOf("date-event","weekday")});
const closedException=boundedPort<{},TimeValue>("calendar.right-bound-exception",{});
function restrict(h:Source,t:TimeValue):TimeValue{
 const range={start:h.range.start,end:t.range.end},s=t.schedule;
 const restriction=s.dayOfWeek?{excludedWeekdays:s.dayOfWeek}:{excludedDates:s.calendarEvents!.map(e=>e.isoDate)};
 return {range,slots:TimeSlot.Exclusion,schedule:{sourceRanges:[range]},origins:[h.first,...t.origins],daughters:[],
  calendarRestriction:{...restriction,localRanges:[range],evidence:[{rule:"calendar.excluded-positions",kind:"calendar-exclusion",ranges:[range]}]}};
}
/** A physically closed temporal operand cannot become another unrestricted
 * interior constituent. One original preceding Time may add it only when the
 * role is not already occupied. This is shared by exclusions and date edges. */
export function terminalTimeRole(role:keyof Occupancy,closed:Port<{},TimeValue>,single:string,after:string){
 const suffix=clinicalSourceRegion.suffix;
 return [deriveUnary({id:single,input:closed,out:openPostposedTime,fromRegion:suffix,assign:{...roleEquations(k=>literal(k===role)),sourceClosed:literal(true),singularImmediate:literal(false)},selectedInputs:"left",realize:(_f,r)=>r.value}),
  deriveBinary({id:after,left:standingTime,right:closed,out:openPostposedTime,fromRegion:suffix,leftRequires:[is(slot(standingTime,role),false)],
   assign:{...roleEquations(k=>k===role?literal(true):k==="immediate"?literal(false):fromLeft(k)),sourceClosed:literal(true),singularImmediate:literal(false)},selectedInputs:"both",realize:(_f,t,r)=>selectedUnion(t.value,r.value)})];
}
export function calendarExclusion(out:Port<{readonly kind:TimingAtom},TimeValue>):import("../../family").GrammarFamily["phraseRules"]{
 const suffix=clinicalSourceRegion.suffix;
 return [deriveBinary({id:"calendar.excluded-positions",left:calendarExceptionHead,right:calendarOperands,out,
  assign:{kind:literal("calendar-exception")},selectedInputs:"both",realize:(_f,h,d)=>restrict(h.value,d.value)}),
  // A right-closed list cannot return as a free interior modifier. Its real
  // boundary permits a prefix Time followed by this qualified end, not an
  // unrestricted Cartesian product with another arbitrary-length modifier.
  deriveBinary({id:"calendar.excluded-closed-positions",left:calendarExceptionHead,right:fencedCalendarOperands,out:closedException,
   fromRegion:suffix,assign:{},selectedInputs:"both",realize:(_f,h,d)=>restrict(h.value,d.value)}),
  ...terminalTimeRole("exclusion",closedException,"calendar.closed-exception-time","calendar.time-with-closed-exception")];
}
