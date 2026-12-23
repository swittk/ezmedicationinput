import {markNegative,directiveReading,type SignedAction,type NegativeOperator} from "./signed-result";
export {directiveReading,inheritOperator,type SignedAction,type NegativeOperator} from "./signed-result";
import {negativeOperator} from "./negative-source";
import {originalReceipts} from "../../registered-source";
import type { CompositionSourceContext } from "../../source-context";
import { clinicalActionPort, type ClinicalAction } from "../action";
import { agree, binary, field, is, present, recordPort, same, unary, lexeme, port, type Lexeme } from "../../kernel";

export const negativePort=port<NegativeOperator>("directive-scope.prohibitive-marker",v=>[v.occurrence,v.range.start,v.range.end]);
export const signedPort=recordPort<SignedAction>("directive-scope.signed-head",{directive:true,frame:true,input:true,start:true,end:true,amount:true,route:true,target:true,operator:true});
export function negativeLexicalReceipts(c:CompositionSourceContext) {
  // The retired prototype can inspect an issued operator result, but
  // cannot define which source spans license a second negative reading.
  return originalReceipts([negativeOperator],c).map(f=>lexeme(negativePort,f.start,f.end,f.selectedResult!.value as NegativeOperator,f.source));
}

const head=field(clinicalActionPort,"head",a=>a.frame);
const director=field(clinicalActionPort,"directive.head",a=>a.directive.frame);
const holder=field(clinicalActionPort,"target.owner",a=>a.withholding?a.withholding.frame:a.frame);
const doseOwner=field(clinicalActionPort,"amount.owner",a=>a.amount?a.amount.actionBinding?.frame:a.frame);
const polarity=field(clinicalActionPort,"polarity",a=>a.frame.polarity);
const independent=field(clinicalActionPort,"independent",a=>!a.directive.dependent);
const target=field(clinicalActionPort,"target",a=>a.withholding);
const intrinsic=field(clinicalActionPort,"intrinsic-withholding",a=>!!a.definition.argumentParserConfig?.medicationConditionEffect &&
  !a.withholding?.requiresNegation);
const nextHead=field(negativePort,"next-head.start",m=>m.next);
const headStart=field(clinicalActionPort,"head.start",a=>a.directive.head.start);
const originalOwner=[same(head,director),same(head,holder),same(head,doseOwner)];

export const ownedActionRules=[
  binary({id:"directive-scope.explicit-negative-head",left:negativePort,right:clinicalActionPort,out:signedPort,
    rightRequires:[...originalOwner,is(polarity,undefined),is(independent,true)],
    unify:[agree(nextHead,headStart)],
    apply:({value:m},{value:a})=>markNegative(m,a)}),
  unary({id:"directive-scope.intrinsic-withholding",input:clinicalActionPort,out:signedPort,
    requires:[...originalOwner,present(target),is(intrinsic,true)],
    apply:({value:a})=>directiveReading(a,a.directive,a.frame.span.start)})
];
