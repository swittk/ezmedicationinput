import {boundedPort,deriveBinary,deriveUnary,functionalSource,mappedLexical,slot,literal} from "../../bounded";
import {is,type Lexeme} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import {originalMatch,sourceOccurrence} from "../../original-source";
import {dividedDoseCountAt} from "../../../hpsg/quantity-lexicon";
import type {Token} from "../../../parser-state";
import type {CompositionMember} from "../../domain";
import {actionSlots,measuredMemberPort,quantifiedNominal} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {periodPort} from "../temporal/certified";
import type {TimeValue} from "../temporal/values";
import {realizeOwnedTime} from "../temporal/owned-time";
import {publishMember} from "../program/completion";
import {compactPeriodTotalAt,type PeriodTotal} from "./source";
import {apportion} from "./partition";
import {dimension,type Division,type PeriodDose} from "./numeric-values";
import type {FhirPeriodUnit} from "../../../types";

/** The existing positional vocabulary offers exactly one complete reading
 * per start, or none. Neither recognizer returns an alternative list to slice.
 * No numerical or extent ceiling is inferred. */
const divisors=functionalSource<Token,Division,CompositionSourceContext>((_tokens,start,c)=>{
  const n=dividedDoseCountAt(c,start);if(!n)return;
  const source=sourceOccurrence(c,"division-cardinality",start,n.end);
  return {end:n.end,row:{source,count:n.unresolved?undefined:n.count}};
});
const totals=functionalSource<Token,PeriodTotal,CompositionSourceContext>((_tokens,start,c)=>compactPeriodTotalAt(c,start));
type Empty=Record<never,never>;
const divisor=boundedPort<Empty,Division>("quantity.original-cardinality",{},mappedLexical(divisors,m=>({facet:{},value:m.row}),{source:m=>m.row.source}));
const compact=boundedPort<Empty,PeriodTotal>("quantity.original-period-total",{},mappedLexical(totals,m=>({facet:{},value:m.row}),{source:m=>m.row.source}));
interface Distribution{readonly period:TimeValue;readonly divisor:Division}
const modifier=boundedPort<Empty,Distribution>("quantity.distribution-period",{});
const done=boundedPort<Empty,CompositionMember>("quantity.allocated-member",{});
function finish(m:CompositionMember,d:Division,t?:TimeValue){
  const {owner,quantity:old}=m.administration!, prior=(old as PeriodDose).periodTotal;
  const weighted=old.unit!.endsWith("/kg"),unit=weighted?old.unit!.slice(0,-3):old.unit!;
  const n=prior?.numerator??(old.range?{range:old.range,unit,dimension:dimension(unit)}:{value:old.value!,unit,dimension:dimension(unit)});
  if(t){
    const timed=realizeOwnedTime(m,t,owner,"administration");
    return apportion(timed,d,old,owner,prior,timed.synsem.head.schedule,n);
  }
  const den=prior!.denominators.find(x=>x.dimension==="time")!;
  return apportion(m,d,old,owner,prior,{period:den.value,periodUnit:den.unit as FhirPeriodUnit},n);
}
export const certifiedDivisionGrammar:GrammarFamily={
 lexicalPorts:[divisor,compact],lexicalReceipts(c){
   const out:Lexeme<any>[]=[];
   for(let i=0;i<c.limit;i++){
     const count=divisors.at(c.tokens,i,c);
     if(count)out.push(originalMatch(c,divisor,count,count.row.source));
     const total=totals.at(c.tokens,i,c);
     if(total)out.push(originalMatch(c,compact,total,total.row.source));
   }return out;
 },
 phraseRules:[
   // The same original action's Amount discharge accepts either kind of noun.
   deriveUnary({id:"quantity.period-total-as-nominal",input:compact,out:quantifiedNominal,assign:{quantity:literal(true),basis:literal("periodTotal")},realize:(_f,a)=>a.value}),
   deriveBinary({id:"quantity.period-before-divisor",left:periodPort,right:divisor,out:modifier,
     leftRequires:[is(slot(periodPort,"precision"),"point")],assign:{},realize:(_f,t,d)=>({period:t.value,divisor:d.value})}),
   deriveBinary({id:"quantity.period-after-divisor",left:divisor,right:periodPort,out:modifier,
     rightRequires:[is(slot(periodPort,"precision"),"point")],assign:{},realize:(_f,d,t)=>({period:t.value,divisor:d.value})}),
   // One arithmetic and ownership relation, irrespective of the two surface orders.
   deriveBinary({id:"quantity.period-divides-amount",left:measuredMemberPort,right:modifier,out:done,
     assign:{},realize:(_f,m,x)=>finish(m.value,x.value.divisor,x.value.period)}),
   // The counter is on the compact period noun's own clinical head; source-only
   // totals are deliberately not an executable member of the public course.
   deriveBinary({id:"quantity.compact-total-divisor",left:actionSlots,right:divisor,out:done,
     leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"periodTotal")],
     assign:{},realize:(_f,a,d)=>finish(publishActionMember(a.value),d.value)}),
   publishMember(done)
 ]};
