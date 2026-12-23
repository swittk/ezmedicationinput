import {binary,is} from "../../kernel";
import {clinicalActionPort,nominalPort} from "./terms";
import {openPort,quantity,discharge} from "./discharge";
import {AdviceArgumentRole as R} from "../../../types";
import {acceptsElidedRepeatDose,definitionCanRepresentPrimaryAdministration,isMedicationWithholdingHeadCandidate,
  medicationInstructionActionTypedWithholdingTarget} from "../../../instruction-action-terminology";
import type {HpsgDoseFeature,HpsgInstructionWithholdingDaughter} from "../../../hpsg/signature";

/** A lexical quantity by itself is not a dose. The actual head's valence
 * distinguishes a preparation material, repeat reference, signed target and
 * a positive independent administration. No later carrier can choose again. */
export const selectQuantity=binary({id:"action.selected-quantity",left:openPort,right:nominalPort,out:clinicalActionPort,
  rightRequires:[is(quantity,true)],apply:({value:o},{value:n})=>{
    const a=o.action,def=a.definition;
    const prep=def.acceptsAmount && (def.semanticClass==="prepare" || !!def.procedural && def.definesDose && !definitionCanRepresentPrimaryAdministration(def));
    const repeat=def.semanticClass==="repeat" && acceptsElidedRepeatDose(def);
    const signed=!!def.argumentParserConfig?.medicationConditionEffect;
    if(a.amount || a.repeatAmount || a.frame.args.some(x=>x.quantity && x.role===R.Amount) ||
      !(def.definesDose && def.acceptsAmount!==false || prep || repeat || signed))return;
    // A dose cannot retroactively convert an already discharged care clock
    // into medication time. A still-unresolved temporal slot is separate.
    if(!prep && !repeat && !signed && o.carrier?.synsem.head.schedule?.attachmentClass==="procedure")return;
    const role=prep && def.argumentParser==="mix-substance"?R.Theme:n.argument.role;
    if(prep && role===R.Theme && a.frame.args.some(x=>x.role===role))return; // one selected Theme; a measured named NP is a single daughter
    const {action,selected}=discharge(o,n,role),frame=action.frame;
    const d:HpsgDoseFeature={...n.dose!,attachmentClass:prep||signed||repeat?"procedure":"administration",
      actionBinding:{frame,argument:selected,...(prep?{preparation:role===R.Theme?"theme" as const:"amount" as const}:{})}};
    let withholding:HpsgInstructionWithholdingDaughter|undefined=action.withholding;
    const conditional=medicationInstructionActionTypedWithholdingTarget(def,frame.args)===true;
    if(conditional || isMedicationWithholdingHeadCandidate(def,true)&&medicationInstructionActionTypedWithholdingTarget(def,frame.args,true)===true){
      withholding={frame,target:{dose:{value:d.value,range:d.range,unit:d.unit},sourceActionRanges:[frame.span]},targetComplete:true,
        targetSource:selected.span?[selected.span]:[],...(!conditional?{requiresNegation:true as const}:{})};
    }
    return {...action,withholding,amount:!repeat&&!signed?d:action.amount,repeatAmount:repeat?{argument:selected,amount:d}:action.repeatAmount};
  }});
