import type {GrammarFamily} from "../../family";
import {divisionPorts,divisionReceipts} from "./lexicon";
import {binary,port,unary,field,is} from "../../kernel";
import {memberPort,keyParts,type CompositionMember} from "../../domain";
import {partition,type Partition} from "./partition";
import {nominalPort} from "../action/terms";
import {timePort,bindTime} from "../temporal/productions";
import {timeSlots,TimeSlot} from "../temporal/values";
import {divisionPort,dimensionalPort,type Division} from "./lexicon";
export {divisionPorts,divisionReceipts} from "./lexicon";
const pending=port<Partition>("quantity.division-selection",p=>[...keyParts(p.m.key),p.d.source.first,p.d.source.last]);
const eligible=field(memberPort,"division.actual-positive-dose",m=>{
  const admin=m.administration,owner=admin?.owner,dose=admin?.quantity;
  return !!owner&&!!dose&&owner===m.temporalBoundary?.after&&dose===m.synsem.head.dose&&
    dose.actionBinding?.frame===owner&&owner.args.indexOf(dose.actionBinding.argument)>=0&&!dose.actionBinding.preparation&&
    !owner.polarity&&!owner.modality&&dose.attachmentClass!=="procedure"&&!!dose.unit&&
    !dose.divisionCount&&!dose.clinicalQuantity?.dividedDoseCount&&
    (!dose.clinicalQuantity||dose.clinicalQuantity.representation==="dose")&&!dose.allocation;
});
export const divisionRules=[
  unary({id:"quantity.dimensional-amount",input:dimensionalPort,out:nominalPort,apply:n=>n.value}),
  binary({id:"quantity.original-divisor",left:memberPort,right:divisionPort,out:pending,leftRequires:[is(eligible,true)],
    apply:({value:m},{value:d}):Partition=>({m,d})}),
  unary({id:"quantity.divide-original-total",input:pending,out:memberPort,apply:p=>partition(p.value)}),
  binary({id:"quantity.following-period",left:pending,right:timePort,out:memberPort,
    apply:({value:p},{value:t})=>{if(!(t.slots&TimeSlot.Cadence)||p.m.synsem.head.schedule && timeSlots(p.m.synsem.head.schedule)&TimeSlot.Cadence)return;
      const m=bindTime(p.m,t,"after");return m?partition({m,d:p.d}):undefined;}})
];

export const divisionGrammar:GrammarFamily={lexicalPorts:divisionPorts,lexicalReceipts:divisionReceipts,phraseRules:divisionRules};
