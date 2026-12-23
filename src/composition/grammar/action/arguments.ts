import {medicationInstructionActionTypedWithholdingTarget} from "../../../instruction-action-terminology";
import {measuredNominalRules} from "./measured-nominal";
import {binary,is} from "../../kernel";
import {clinicalActionPort,nominalPort,governorPort,articlePort,perDosePort,type Source} from "./terms";
import {openPort,quantity,anatomy,discharge} from "./discharge";
import {AdviceArgumentRole as R,AdviceRelation as Rel} from "../../../types";
function cover(a:Source,b:Source):Source {
  const range={start:a.range.start,end:b.range.end};
  return {...b,first:a.first,range,text:a.input.slice(range.start,range.end)};
}
export const nominalRules=[
  ...measuredNominalRules,
  binary({id:"action.quantity-prefix",left:perDosePort,right:nominalPort,out:nominalPort,rightRequires:[is(quantity,true)],
    apply:({value:l},{value:n})=>!n.governor?{...n,source:cover(l,n.source),governor:l}:undefined}),
  binary({id:"action.nominal-determiner",left:articlePort,right:nominalPort,out:nominalPort,rightRequires:[is(quantity,false)],
    apply:({value:l},{value:n})=>!n.governor&&(!l.requiresAnatomy||!!n.site)&&n.source.first.sourceStart===n.argument.span?.start?
      {...n,source:cover(l,n.source)}:undefined}),
  binary({id:"action.governed-nominal",left:governorPort,right:nominalPort,out:nominalPort,rightRequires:[is(quantity,false)],
    apply:({value:g},{value:n})=>!n.governor?
      {...n,source:cover(g.source,n.source),governor:g.source,argument:{...n.argument,relation:g.relation}}:undefined}),
  binary({id:"action.selected-nominal",left:openPort,right:nominalPort,out:clinicalActionPort,
    rightRequires:[is(quantity,false),is(anatomy,false)],apply:({value:o},{value:n})=>{
      const a=o.action,def=a.definition,profile=def.argumentParser,arg=n.argument;
      let role=arg.role;
      if(role===R.Time || role===R.Activity){
        if(!def.procedural || a.amount && !a.amount.actionBinding?.preparation ||
          !n.governor || !arg.conceptId || arg.relation!==Rel.Before && arg.relation!==Rel.After && arg.relation!==Rel.During)return;
      }else if(arg.relation){
        if(!def.procedural || !n.governor || role!==R.Substance && role!==R.Material && role!==R.Object &&
          role!==R.Container && role!==R.Destination && role!==R.Theme)return;
      }else{
        const allowed=def.argumentParserConfig?.directObjectRole;
        if(allowed)role=allowed;
        else if(role===R.Condition || role===R.Site || role===R.Amount || role===R.Duration)return;
        else if(profile==="container-activity" && role===R.Object)role=R.Container;
        else if(!def.procedural && role!==R.Object && role!==R.Theme && role!==R.Manner || role===R.Result && profile!=="result")return;
      }
      if(a.frame.args.some(x=>x.role===role&&x.relation===arg.relation))return;
      const {action,selected}=discharge(o,n,role);
      if(!arg.relation && selected.conceptId==="medication-dose" && selected.span && (role===R.Object||role===R.Theme) &&
          medicationInstructionActionTypedWithholdingTarget(def,action.frame.args)===true) {
        return {...action,withholding:{frame:action.frame,targetComplete:true as const,targetSource:[selected.span],
          target:{sourceActionRanges:[action.frame.span]}}};
      }
      return action;
    }})
];
