import {punctuationPort} from "../program/terminal";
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
export const exceptionOperator=boundedPort<{},Source>("time.selected-exception-governor",{});
export const calendarOperands=boundedPort<{kind:TimingAtom},TimeValue>("calendar.restrictable-positions",{kind:oneOf("date-event","weekday")});
export const fencedCalendarOperands=boundedPort<{kind:TimingAtom},TimeValue>("calendar.right-bound-positions",{kind:oneOf("date-event","weekday")});
/** An uncounted universal day is the domain of an Except phrase. It
 * supplies the customary daily cadence only if the prescription has no
 * own cadence; it never replaces an independently authored visit count. */
/** The actual selected weekday set may supply a relative week-domain. A
 * civil date, an exclusion and a multi-week stride are not such evidence. */
export const namedWeekDomain=boundedPort<{cadence:boolean},TimeValue>("calendar.named-week-domain",{cadence:oneOf(false,true)});
export const universalCivilDay=boundedPort<{},TimeValue>("calendar.universal-civil-day",{});
type Subtraction={governor:Source;domain?:TimeValue};
const subtraction=boundedPort<{},Subtraction>("calendar.subtract-members",{});
const closedException=boundedPort<{},TimeValue>("calendar.right-bound-exception",{});
function restrict({governor:h,domain}:Subtraction,t:TimeValue):TimeValue{
 const range={start:domain?.range.start??h.range.start,end:t.range.end},s=t.schedule;
 const restriction=s.dayOfWeek?{excludedWeekdays:s.dayOfWeek}:{excludedDates:s.calendarEvents!.map(e=>e.isoDate)};
 return {range,slots:TimeSlot.Exclusion,schedule:{sourceRanges:[range]},defaultCadence:domain?.schedule,origins:[...domain?.origins??[],h.first,...t.origins],daughters:[],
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
 return [deriveUnary({id:"time.exception-operator",input:calendarExceptionHead,out:exceptionOperator,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
  deriveBinary({id:"time.delimited-exception-operator",left:punctuationPort,right:calendarExceptionHead,out:exceptionOperator,leftRequires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{},selectedInputs:"right",realize:(_f,_p,h)=>h.value}),
  deriveUnary({id:"calendar.implicit-exclusion-domain",input:exceptionOperator,out:subtraction,assign:{},selectedInputs:"left",realize:(_f,h)=>({governor:h.value})}),
  deriveBinary({id:"calendar.overt-exclusion-domain",left:universalCivilDay,right:exceptionOperator,out:subtraction,assign:{},selectedInputs:"both",realize:(_f,d,h)=>({domain:d.value,governor:h.value})}),
  deriveBinary({id:"calendar.excluded-positions",left:subtraction,right:calendarOperands,out,
  assign:{kind:literal("calendar-exception")},selectedInputs:"both",realize:(_f,h,d)=>restrict(h.value,d.value)}),
  // A right-closed list cannot return as a free interior modifier. Its real
  // boundary permits a prefix Time followed by this qualified end, not an
  // unrestricted Cartesian product with another arbitrary-length modifier.
  deriveBinary({id:"calendar.excluded-closed-positions",left:subtraction,right:fencedCalendarOperands,out:closedException,
   fromRegion:suffix,assign:{},selectedInputs:"both",realize:(_f,h,d)=>restrict(h.value,d.value)}),
  ...terminalTimeRole("exclusion",closedException,"calendar.closed-exception-time","calendar.time-with-closed-exception")];
}
