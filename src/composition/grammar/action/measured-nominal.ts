import {binary,field,is,type RegisteredRule} from "../../kernel";
import {nominalPort,partitivePort,type LocalNominal} from "./terms";
import {getMedicationInstructionConcept} from "../../../instruction-concept-terminology";
import {quantity} from "./discharge";
import {AdviceArgumentRole as Role} from "../../../types";

/** Measure is a property of the selected substance, not a new product or
 * medication quantity. Either surface order uses the same typed relation.
 * No parent Action, preparation marker, Time, or other history participates. */
const measure=is(quantity,true);
function drug(n:LocalNominal){const a=n.argument,c=a.coding;return a.role===Role.Theme && a.conceptId==="product" && !!c?.code && getMedicationInstructionConcept(c.code,c.system)===getMedicationInstructionConcept(a.conceptId);}
const noun=is(field(nominalPort,"amount-bearing-substance",n=>!n.dose && !n.argument.quantity &&
 !n.governor && !!n.argument.conceptId && (n.argument.role===Role.Substance||n.argument.role===Role.Material||drug(n))),true);
function measured(n:LocalNominal,q:LocalNominal,first:LocalNominal,last:LocalNominal):LocalNominal|undefined{
 if(q.governor || !q.argument.quantity)return;
 const range={start:first.source.range.start,end:last.source.range.end};
 const source={...n.source,first:first.source.first,last:last.source.last,range,text:n.source.input.slice(range.start,range.end)};
 return {source,...(drug(n)?{dose:q.dose}:{}),argument:{...n.argument,span:range,text:source.text,quantity:q.argument.quantity}};
}
export const measuredNominalRules:readonly RegisteredRule[]=[
 binary({id:"nominal.partitive-substance",left:partitivePort,right:nominalPort,out:nominalPort,rightRequires:[noun],
  apply:({value:of},{value:n})=>n.governor || n.source.range.start!==n.argument.span?.start ? undefined :
    {...n,source:{...n.source,first:of.first,range:{start:of.range.start,end:n.source.range.end},text:n.source.input.slice(of.range.start,n.source.range.end)}}}),
 binary({id:"nominal.preposed-measure",left:nominalPort,right:nominalPort,out:nominalPort,
  leftRequires:[measure],rightRequires:[noun],apply:(q,n)=>measured(n.value,q.value,q.value,n.value)}),
 binary({id:"nominal.postposed-measure",left:nominalPort,right:nominalPort,out:nominalPort,
  leftRequires:[noun],rightRequires:[measure],apply:(n,q)=>measured(n.value,q.value,n.value,q.value)})
];
