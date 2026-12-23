import {dimension} from "../quantity-division/numeric-values";
import {dottedDoseUnitAt,medicationAmountAt,plainClinicalNumberAt,type QuantityLexicalContext} from "../../../hpsg/quantity-lexicon";
import {AdviceArgumentRole} from "../../../types";
import type {CompositionSourceContext} from "../../source-context";
import type {LocalNominal} from "./terms";
import type {Token} from "../../../parser-state";
import {sourceOccurrence} from "../../original-source";
import {PER_DOSE_MARKER,isOriginalVisitClassifier} from "../../../hpsg/lexical-classes";
import {functionalSource,lexicalVocabulary,tokenText} from "../../vocabulary";

// A provider invocation observes one original vector, options and extent.
const scans=new WeakMap<CompositionSourceContext,QuantityLexicalContext>();
export function originalScan(ctx:CompositionSourceContext):QuantityLexicalContext{
  let scan=scans.get(ctx);
  if(!scan)scans.set(ctx,scan={tokens:ctx.tokens,options:ctx.options,limit:ctx.limit});
  return scan;
}

/** Both lexical relations are functions of one original start. A true
 * numeric expression may have arbitrary width; its end is never capped.
 * The dotted alternative reuses the cached ordinary reading, not a rescan. */
type SourceMeasure=LocalNominal & {readonly positive:boolean;readonly visitClassifier:boolean;readonly dimension:ReturnType<typeof dimension>;readonly precision:"range"|"point"};
export const originalQuantity=functionalSource<Token,SourceMeasure,CompositionSourceContext>((_tokens,i,ctx)=>{
  const qctx=originalScan(ctx),q=medicationAmountAt(qctx,i);
  if(!q?.unit)return;
  const unit=q.unit,value=q.range?undefined:plainClinicalNumberAt(qctx,i)?.value;
  if(value===undefined&&!q.range)return;
  const source=sourceOccurrence(ctx,"quantity-vocabulary",i,q.end),dose={value,range:q.range,unit};
  const argument={role:AdviceArgumentRole.Amount,text:source.text,normalized:unit,span:source.range,quantity:{value,range:q.range,unit}};
  return {row:{source,argument,dose,positive:(q.range?.low??value!)>0,visitClassifier:isOriginalVisitClassifier(ctx.tokens[q.end-1]),dimension:dimension(unit),precision:q.range?"range":"point"},end:q.end};
});
export const dottedQuantity=functionalSource<Token,SourceMeasure,CompositionSourceContext>((tokens,i,ctx)=>{
  const primary=originalQuantity.at(tokens,i,ctx);if(!primary)return;
  const {end,row}=primary;
  if(end>=ctx.limit || dottedDoseUnitAt(tokens,end-1)!==row.dose!.unit)return;
  const source=sourceOccurrence(ctx,"quantity-vocabulary",i,end+1);
  return {row:{...row,source,argument:{...row.argument,text:source.text,span:source.range}},end:end+1};
});
export function quantityNominalsAt(ctx:CompositionSourceContext,i:number,emit:(i:number,j:number,n:LocalNominal)=>void){
  for(const table of [originalQuantity,dottedQuantity]){
    const m=table.at(ctx.tokens,i,ctx);if(m)emit(i,m.end,m.row);
  }
}

export const perDoseVocabulary=lexicalVocabulary<string,Token>([PER_DOSE_MARKER],row=>[row],tokenText<Token>("canonical","lower"));
