import { lexeme, port, unary, type Lexeme } from "../../kernel";
import { termPort } from "./productions";
import { timeSlots, type TimeValue } from "./values";
import { calendarDateSchedule } from "../../../hpsg/calendar-date-feature";
import type { CompositionSourceContext } from "../../source-context";
import type { MedicationDateListMatch } from "../../../date-interpretation";

export const calendarDatePort=port<MedicationDateListMatch>("calendar.resolved-date",d=>[d]);
/** The local date provider owns lexical parsing, locale, exclusive/inclusive
 * relation and Gregorian resolution. Preserve each original dated occurrence. */
export function calendarLexicalReceipts(c:CompositionSourceContext):Lexeme<MedicationDateListMatch>[] {
  if(!c.dateSpans.length)return [];
  const starts=new Map<number,number>(),ends=new Map<number,number>();
  for(let i=0;i<c.limit;i++){starts.set(c.tokens[i].sourceStart,i);ends.set(c.tokens[i].sourceEnd,i+1);}
  const out:Lexeme<MedicationDateListMatch>[]=[];
  for(const d of c.dateSpans){
    const start=starts.get(d.start),end=ends.get(d.end);
    if(start!==undefined && end!==undefined && start<end && !d.unresolved && d.events.length)
      out.push(lexeme(calendarDatePort,start,end,d,d,end-start));
  }
  return out;
}
export const calendarRules=[
  unary({id:"calendar.original-date-relation",input:calendarDatePort,out:termPort,apply:({value:d}):TimeValue|undefined=>{
    const s=calendarDateSchedule(d);if(!s)return;
    const range={start:d.start,end:d.end};
    return {schedule:{...s,sourceRanges:[range]},slots:timeSlots(s),range,origins:[d]};
  }})
];
