import { offsetPorts, offsetLexicalReceipts } from "./position-offset";
import { calendarDatePort, calendarLexicalReceipts } from "./calendar";
import { lexeme, type Lexeme } from "../../kernel";
import type { CompositionSourceContext } from "../../source-context";
import { exactCountCardinalValue, maximumCountLeadAt, maximumCountValueIndex, maximumDosePeriodAt } from "../../../hpsg/occurrence-quantity-lexicon";
import type { HpsgScheduleFeature } from "../../../hpsg/signature";
import { CLOCK_LEAD_TOKENS, EVENT_PREPOSITIONS, normalizeTokenLower, parseClockAt, eventTimingExpressionAt, clinicalDurationAt,
  SINGLE_OCCURRENCE_PHRASES, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, OCCURRENCE_COUNT_WORDS, TIMING_ANAPHORA_PHRASES, matchesTimingAnaphora, weeklyWeekdayFromSurface } from "../../../hpsg/lexical-classes";
import { EVERY_INTERVAL_TOKENS, FREQUENCY_TIMES_WORDS, FREQUENCY_SIMPLE_WORDS, COUNT_MARKER_TOKENS, weekdayComplementNominalEnd, mapFrequencyAdverb, buildPeriodScheduleFeature } from "../../../hpsg/timing-lexicon";
import { getDayOfWeekMeaning } from "../../../lexer/meaning";
import { TIMING_ABBREVIATIONS, WORD_FREQUENCIES } from "../../../maps";
import { compactIntervalParts, mapIntervalUnit } from "../../../timing-period";
import { resolveActionRelationSurface } from "../../../relation-terminology";
import { AdviceArgumentRole as R,AdviceRelation,type AdviceArgument, type EventTiming } from "../../../types";
import { TimeSlot,timeSlots,type TimeValue } from "./values";
import { timeAtomPort,positionMarkerPort,countIntroduction,type PositionMarker } from "./productions";
import { directDoseUnitAfter } from "../../../hpsg/quantity-lexicon";

export const temporalLexicalPorts=[timeAtomPort,positionMarkerPort,calendarDatePort,countIntroduction,...offsetPorts];
type Receipt=ReturnType<typeof offsetLexicalReceipts>[number]|Lexeme<{readonly source:object;readonly range:{start:number;end:number}}>|Lexeme<TimeValue>|Lexeme<PositionMarker>|ReturnType<typeof calendarLexicalReceipts>[number];
/** Publish only a local vocabulary reading: the registered lexical pack,
 * dates, numbers and units. No action candidate lookup or whole-clause grammar. */
export function temporalLexicalReceipts(c:CompositionSourceContext):Receipt[] {
  const out:Receipt[]=[...calendarLexicalReceipts(c),...offsetLexicalReceipts(c)], {tokens,limit}=c;
  const words=tokens.map(normalizeTokenLower);
  for(let i=0;i<limit;i++){
    const first=tokens[i],w=words[i],next=words[i+1],follow=words[i+2], pos=first.sourceStart;
    const arg=(at:number,end:number,data:Omit<AdviceArgument,"span"|"text">):AdviceArgument=>{
      const span={start:tokens[at].sourceStart,end:tokens[end-1].sourceEnd};
      return {...data,span,text:c.state.input.slice(span.start,span.end)};
    };
    function emit(end:number,tag:string,schedule:HpsgScheduleFeature,anchor?:string,argument?:AdviceArgument){
      if(end>limit)return;
      const last=tokens[end-1],range={start:pos,end:last.sourceEnd},slots=timeSlots(schedule);
      if(!slots)return;
      const value={...schedule,sourceRanges:[range]};
      const v:TimeValue={schedule:value,slots,range,daughters:argument?[{value,sourceRange:range,argument}]:undefined,
        origins:[tag,first,last],eventHead:anchor};
      out.push(lexeme(timeAtomPort,i,end,v,first,end-i));
    }
    const rel=resolveActionRelationSurface(w), clock=CLOCK_LEAD_TOKENS.has(w),event=EVENT_PREPOSITIONS.has(w);
    const governed=rel===AdviceRelation.Before||rel===AdviceRelation.After||rel===AdviceRelation.With?rel:undefined;
    const accepts=(clock ? TimeSlot.Clock|TimeSlot.Anchor:0)|(event||rel===AdviceRelation.In||governed?TimeSlot.Anchor:0)|
      (rel===AdviceRelation.On || rel===AdviceRelation.In?TimeSlot.Calendar:0);
    if(accepts)out.push(lexeme(positionMarkerPort,i,i+1,{source:first,range:{start:pos,end:first.sourceEnd},accepts,relation:governed},first));
    const point=parseClockAt(tokens,i,limit);
    if(point)emit(i+point.tokens.length,"clock",{timeOfDay:[point.value]},undefined,arg(i,i+point.tokens.length,{role:R.Time,normalized:point.value}));
    const anchor=eventTimingExpressionAt(tokens,i,undefined,limit);
    if(anchor)emit(i+anchor.length,"event",{when:[anchor.timing]},w);
    const days=getDayOfWeekMeaning(first), weekly=weeklyWeekdayFromSurface(w);
    if(days?.length||weekly)emit(i+1,"day",{dayOfWeek:days??[weekly!]});
    const timing=first.annotations?.timingAbbreviation??TIMING_ABBREVIATIONS[w];
    if(timing && (!anchor||timing.frequency!==undefined || timing.period!==undefined)){
      const {frequency,frequencyMax,period,periodMax,periodUnit,when,code}=timing;
      emit(i+1,"abbreviation",{frequency,frequencyMax,period,periodMax,periodUnit,when:when?.slice(),timingCode:code},when?.length===1?w:undefined);
    }
    const simple=FREQUENCY_SIMPLE_WORDS[w], wf=WORD_FREQUENCIES[w], unit=mapFrequencyAdverb(w);
    if(simple===1 && !mapFrequencyAdverb(next))emit(i+1,"once",{count:1});
    for(const phrase of SINGLE_OCCURRENCE_PHRASES)if(phrase[0]===w && phrase.length<=limit-i &&
      phrase.every((part,j)=>part===words[i+j]))emit(i+phrase.length,"single-occurrence",{count:1});
    if(wf&&!timing)emit(i+1,"frequency",{frequency:wf.frequency,period:1,periodUnit:wf.periodUnit});
    if(simple&&next){
      const per=mapFrequencyAdverb(next);
      if(per)emit(i+2,"frequency",{frequency:simple,period:1,periodUnit:per});
    }
    const n=exactCountCardinalValue(first), n2=exactCountCardinalValue(tokens[i+1]);
    if(unit && n2 && FREQUENCY_TIMES_WORDS.has(follow))emit(i+3,"period-count",{frequency:n2,period:1,periodUnit:unit});
    if(n && FREQUENCY_TIMES_WORDS.has(next) && follow){
      const per=mapFrequencyAdverb(follow);
      if(per)emit(i+3,"frequency",{frequency:n,period:1,periodUnit:per});
    }
    if(EVERY_INTERVAL_TOKENS.has(w)&&next){
      const d=clinicalDurationAt(c,i+1,true),per=mapIntervalUnit(next);
      if(d)emit(d.end,"interval",{...buildPeriodScheduleFeature(d.value,d.unit),periodMax:d.maximum});
      else if(per)emit(i+2,"interval",buildPeriodScheduleFeature(1,per));
      else {const weekly=getDayOfWeekMeaning(tokens[i+1]);if(weekly?.length)emit(i+2,"weekday",{dayOfWeek:weekly});}
    }
    const compact=compactIntervalParts(w);
    if(compact&&!timing){const u=mapIntervalUnit(compact.unitSurface);
      if(u)emit(i+1,"interval",{...buildPeriodScheduleFeature(compact.period,u),periodMax:compact.periodMax});}
    if(rel===AdviceRelation.For || COUNT_MARKER_TOKENS.has(w)) {
      out.push(lexeme(countIntroduction,i,i+1,{source:first,range:{start:pos,end:first.sourceEnd}},first));
      const d=clinicalDurationAt(c,i+1,true);
      if(d)emit(d.end,"course",{duration:d.value,durationMax:d.maximum,durationUnit:d.unit,durationComparator:d.comparator},undefined,
        rel===AdviceRelation.For ? arg(i+1,d.end,{role:R.Duration,relation:rel,quantity:d.maximum===undefined?
          {value:d.value,unit:d.unit,comparator:d.comparator}:{range:{low:d.value,high:d.maximum},unit:d.unit}}) : undefined);
      else if(n2&&OCCURRENCE_COUNT_WORDS.has(follow))emit(i+3,"total",{count:n2});
    }
    if(rel===AdviceRelation.After||rel===AdviceRelation.In){
      const delay=clinicalDurationAt(c,i+1);
      if(delay && !delay.comparator)emit(delay.end,"delay",{relativeAdministrationInterval:{value:delay.value,unit:delay.unit}},undefined,
        arg(i+1,delay.end,{role:R.Duration,relation:rel,quantity:{value:delay.value,unit:delay.unit}}));
    }
    // Colons attached to registered heading words remain a single lexer token.
    const heading=w.endsWith(":")?w.slice(0,-1):w;
    if(MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(heading)){
      const head=maximumCountLeadAt(c,i,heading);
      if(head && head.headStart===i){
        const at=maximumCountValueIndex(c,head),count=exactCountCardinalValue(tokens[at]);
        if(count){
          const noun=words[at+1], isOccurrence=OCCURRENCE_COUNT_WORDS.has(noun), q=isOccurrence?undefined:directDoseUnitAfter(c,at+1);
          const after=isOccurrence?at+2:q?.end??at+1, denom=maximumDosePeriodAt(c,after);
          if(denom && "period" in denom){
            const {period,periodUnit}=denom;
            emit(after+denom.tokens.length,"limit",q?{maxDosePerPeriod:[{amount:count,unit:q.unit,period,periodUnit}]}:{occurrenceCap:{max:count,period,periodUnit}});
          }else if(denom && "administration" in denom && q)
            emit(after+denom.tokens.length,"dose-limit",{maxDosePerAdministration:[{amount:count,unit:q.unit}]});
          else if(!denom && isOccurrence)emit(after,"upper-total",{countMax:count},undefined,
            arg(i,after,{role:R.Time,quantity:{value:count,unit:"1",comparator:"<="}}));
        }
      }
    }
    for(const phrase of TIMING_ANAPHORA_PHRASES)if(phrase[0]===w && matchesTimingAnaphora(tokens,i,limit,phrase)){
      emit(i+phrase.length,"reference",{timingReference:"previous"});break;
    }
    const complement=weekdayComplementNominalEnd(tokens,i,limit);
    if(complement!==undefined)emit(complement,"complement",{timingReference:"previous-weekday-complement"});

  }
  return out;
}
