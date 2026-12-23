import { lexeme, type Lexeme } from "../../kernel";
import type { HpsgClauseContext } from "../../../hpsg/rule-context";
import { countFrequencyRule, compactIntervalRule, separatedIntervalRule, timingLexicalRule,
  eventTimingPhraseRule, dayRangeLexicalRule, calendarDateListRule, countAndDurationRule,
  maximumDosePerPeriodRule, timeOfDayRule, singleOccurrencePhraseRule, monthlyDayOfMonthLexicalRule } from "../../../hpsg/rules/timing-rules";
import { CLOCK_LEAD_TOKENS, EVENT_PREPOSITIONS, normalizeTokenLower } from "../../../hpsg/lexical-classes";
import { resolveActionRelationSurface } from "../../../relation-terminology";
import { AdviceRelation } from "../../../types";
import { TimeSlot,timeFromLexical, type TimeValue } from "./values";
import { timeAtomPort,positionMarkerPort,type PositionMarker } from "./productions";

// Existing lexical productions supply typed, source-bounded daughters; no
// clause controller, Utterance planner, full-input scan or unifier is called.
const vocabulary=[compactIntervalRule(), separatedIntervalRule(), countFrequencyRule(), singleOccurrencePhraseRule(),
  timingLexicalRule(), eventTimingPhraseRule(), dayRangeLexicalRule(), monthlyDayOfMonthLexicalRule(), calendarDateListRule(),
  countAndDurationRule(), maximumDosePerPeriodRule(), timeOfDayRule()];
export const temporalLexicalPorts=[timeAtomPort,positionMarkerPort];
export function temporalLexicalReceipts(context:HpsgClauseContext):(Lexeme<TimeValue>|Lexeme<PositionMarker>)[] {
  const out:(Lexeme<TimeValue>|Lexeme<PositionMarker>)[]=[];
  for(let i=0;i<context.limit;i++){
    const token=context.tokens[i],word=normalizeTokenLower(token);
    const clock=CLOCK_LEAD_TOKENS.has(word), event=EVENT_PREPOSITIONS.has(word), relation=resolveActionRelationSurface(word);
    const accepts=(clock ? TimeSlot.Clock|TimeSlot.Anchor:0)|(event||relation===AdviceRelation.In ? TimeSlot.Anchor:0)|
      (relation===AdviceRelation.On ? TimeSlot.Calendar:0);
    if(accepts)out.push(lexeme<PositionMarker>(positionMarkerPort,i,i+1,{source:token,range:{start:token.sourceStart,end:token.sourceEnd},accepts},token));
    for(const producer of vocabulary) for(const sign of producer.match(context,i)){
      const value=timeFromLexical(sign);
      if(value && sign.span.start===i && sign.span.end<=context.limit)
        out.push(lexeme(timeAtomPort,i,sign.span.end,value,sign,sign.score));
    }
  }
  return out;
}
