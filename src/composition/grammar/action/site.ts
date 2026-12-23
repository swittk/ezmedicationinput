import {anatomicalRoute,siteSelectionRole,completeRecipient} from "../anatomy/recipient";
import {binary,is} from "../../kernel";
import {clinicalActionPort,nominalPort,type LocalNominal} from "./terms";
import {openPort,anatomy,discharge,type Open} from "./discharge";
import {AdviceArgumentRole as R} from "../../../types";
import {relationHasSemanticClass} from "../../../relation-terminology";

/** Both an immediately following Site and one following the same head's
 * selected cadence discharge THIS original anatomy slot. */
export const selectSite=binary({id:"action.selected-anatomy",left:openPort,right:nominalPort,out:clinicalActionPort,
  rightRequires:[is(anatomy,true)],apply:({value:o},{value:n})=>{
    const a=o.action,arg=n.argument,slot=siteSelectionRole(a.definition,a.method);
    if(a.site || slot==="none" || slot==="locative"&&!(arg.relation||anatomicalRoute(n.site!)) ||
       (slot==="locative"||slot==="med-site")&&a.route&&anatomicalRoute(n.site!)&&a.route.code!==anatomicalRoute(n.site!) ||
       arg.relation&&!relationHasSemanticClass(arg.relation,"locative"))return;
    const role=slot==="destination"?R.Destination:arg.role;
    if(a.frame.args.some(x=>x.role===role&&x.relation===arg.relation))return;
    return bindSelectedSite(o,n,role);
  }});
export function bindSelectedSite(o:Open,n:LocalNominal,role:R){
    const {action}=discharge(o,n,role);
    return role!==R.Site?action:completeRecipient({...action,site:{...n.site!,actionOwner:action.frame,
      attachmentClass:action.amount&&!action.amount.actionBinding?.preparation?"administration" as const:"procedure" as const}});
}
