import {dividedDoseCountAt} from "../../../hpsg/quantity-lexicon";
import {lexeme,port,type Lexeme} from "../../kernel";
import type {CompositionSourceContext} from "../../source-context";
import type {Source} from "../action/terms";
import {compactPeriodTotalAt,type PeriodTotal} from "./source";
import type {Division} from "./numeric-values";
export type {Division} from "./numeric-values";
export type {PeriodTotal} from "./source";
export const divisionPort=port<Division>("quantity.division-marker",d=>[d.source.first,d.source.last,d.count??null]);
export const dimensionalPort=port<PeriodTotal>("quantity.dimensional-total",d=>[d.source.first,d.source.last,d.dose!.unit!]);
export const divisionPorts=[divisionPort,dimensionalPort];
export function divisionReceipts(c:CompositionSourceContext){
  const out:Array<Lexeme<Division>|Lexeme<PeriodTotal>>=[],{tokens,limit}=c;
  const source=(tag:string,i:number,j:number):Source=>{const first=tokens[i],last=tokens[j-1],range={start:first.sourceStart,end:last.sourceEnd};
    return {first,last,range,text:c.state.input.slice(range.start,range.end),input:c.state.input,provider:tag};};
  for(let i=0;i<limit;i++){
    const selected=dividedDoseCountAt(c,i);
    if(selected){const s=source("division-cardinality",i,selected.end);
      out.push(lexeme(divisionPort,i,selected.end,{source:s,count:selected.unresolved?undefined:selected.count},s));}
    const total=compactPeriodTotalAt(c,i);
    if(total)out.push(lexeme(dimensionalPort,i,total.end,total.row,total.row.source));
  }
  return out;
}
