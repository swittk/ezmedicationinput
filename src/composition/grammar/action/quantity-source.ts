import {dottedDoseUnitAt,medicationAmountAt,plainClinicalNumberAt} from "../../../hpsg/quantity-lexicon";
import {AdviceArgumentRole} from "../../../types";
import type {CompositionSourceContext} from "../../source-context";
import {type LocalNominal,type Source} from "./terms";

/** Source-only measure noun: attached unit punctuation is an alternative
 * lexical extent, not authority to erase an authored sentence boundary. */
export function quantityNominalsAt(ctx:CompositionSourceContext,i:number,src:(provider:string,i:number,j:number)=>Source,emit:(i:number,j:number,n:LocalNominal)=>void){
  const qctx={tokens:ctx.tokens,options:ctx.options,limit:ctx.limit},q=medicationAmountAt(qctx,i);
  if(!q?.unit)return;
  const unit=q.unit,value=q.range?undefined:plainClinicalNumberAt(qctx,i)?.value;
  if(value===undefined&&!q.range)return;
  const append=(end:number)=>{
    const source=src("quantity-vocabulary",i,end),dose={value,range:q.range,unit};
    const argument={role:AdviceArgumentRole.Amount,text:source.text,normalized:unit,span:source.range,quantity:{value,range:q.range,unit}};
    emit(i,end,{source,argument,dose});
  };
  append(q.end);
  if(q.end<ctx.limit && dottedDoseUnitAt(ctx.tokens,q.end-1)===unit)append(q.end+1);
}
