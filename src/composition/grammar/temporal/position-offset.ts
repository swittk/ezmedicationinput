import source from "../../../hpsg/lexical-classes.json";
import {binary,lexeme,port,type RegisteredRule,type Lexeme} from "../../kernel";
import type {CompositionSourceContext} from "../../source-context";
import {clinicalDurationAt, normalizeTokenLower} from "../../../hpsg/lexical-classes";
import {fixedIntervalMinutes} from "../../../timing-period";
import type {FhirPeriodUnit,TextRange} from "../../../types";
import {termPort} from "./productions";
import {TimeSlot,type TimeValue} from "./values";

export interface Measure {readonly value:number; readonly unit:FhirPeriodUnit;readonly origin:object;readonly range:TextRange}
export interface Operator {readonly direction:1|-1;readonly preposed:boolean;readonly origin:object;readonly range:TextRange}
const elapsed=port<Measure>("time.fixed-magnitude",q=>[q.origin,q.value,q.unit]);
const shift=port<Operator>("time.occurrence-displacement",s=>[s.origin,s.preposed,s.direction]);
export const offsetPorts=[elapsed,shift];
/** Surface paradigms; the two operand directions make exactly the same
 * registered displacement, not separate language-specific schedule rules. */
const operators=source.relativeOccurrenceOperators as readonly {readonly forms:readonly string[];readonly direction:1|-1;readonly preposed:boolean}[];
export function offsetLexicalReceipts(c:CompositionSourceContext):(Lexeme<Measure>|Lexeme<Operator>)[]{
 const out:(Lexeme<Measure>|Lexeme<Operator>)[]=[];
 for(let i=0;i<c.limit;i++){
   const first=c.tokens[i],w=normalizeTokenLower(first);
   for(const op of operators){
     if(w!==op.forms[0] || i+op.forms.length>c.limit)continue;
     let j=1;while(j<op.forms.length && normalizeTokenLower(c.tokens[i+j])===op.forms[j])j++;
     if(j!==op.forms.length)continue;
     const value={direction:op.direction,preposed:op.preposed,origin:first,range:{start:first.sourceStart,end:c.tokens[i+j-1].sourceEnd}};
     out.push(lexeme(shift,i,i+j,value,first));
   }
   const duration=clinicalDurationAt(c,i);
   if(duration&&!duration.comparator && fixedIntervalMinutes(duration.value,duration.unit)!==undefined){
     const value={value:duration.value,unit:duration.unit,origin:first,range:{start:first.sourceStart,end:c.tokens[duration.end-1].sourceEnd}};
     out.push(lexeme(elapsed,i,duration.end,value,first));
   }
 }
 return out;
}
function bind(q:Measure,op:Operator,preposed:boolean):TimeValue|undefined{
 if(op.preposed!==preposed)return;
 const minutes=fixedIntervalMinutes(q.value,q.unit);
 if(minutes===undefined)return;
 const range={start:Math.min(q.range.start,op.range.start),end:Math.max(q.range.end,op.range.end)};
 return {slots:TimeSlot.Relative,range,origins:[op.origin,q.origin],schedule:{administrationOffsetMinutes:op.direction*minutes,sourceRanges:[range]}};
}
export const displacementRules: readonly RegisteredRule[]=[
 binary({id:"time.displacement-prefix",left:shift,right:elapsed,out:termPort,apply:(a,b)=>bind(b.value,a.value,true)}),
 binary({id:"time.displacement-suffix",left:elapsed,right:shift,out:termPort,apply:(a,b)=>bind(a.value,b.value,false)})
];
