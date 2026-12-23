import {anatomicalRoute} from "../anatomy/recipient";
import {binary,is} from "../../kernel";
import {clinicalActionPort,nominalPort} from "./terms";
import {openPort,anatomy,discharge} from "./discharge";
import {AdviceArgumentRole as R} from "../../../types";
import {relationHasSemanticClass} from "../../../relation-terminology";

/** Both an immediately following Site and one following the same head's
 * selected cadence discharge THIS original anatomy slot. */
export const selectSite=binary({id:"action.selected-anatomy",left:openPort,right:nominalPort,out:clinicalActionPort,
  rightRequires:[is(anatomy,true)],apply:({value:o},{value:n})=>{
    const a=o.action,def=a.definition,profile=def.argumentParser,arg=n.argument;
    const destination=profile==="theme-destination-amount" || profile==="amount-material-destination";
    if(a.site || !(def.applicationVerb || profile==="site" || profile==="site-relation" || destination ||
      a.method?.usesSiteRoute || def.semanticClass==="administration" && (!!arg.relation || !!anatomicalRoute(n.site!)) &&
      (!a.route || a.route.code===n.site?.routeHint)) ||
      arg.relation&&!relationHasSemanticClass(arg.relation,"locative"))return;
    const role=destination?R.Destination:arg.role;
    if(a.frame.args.some(x=>x.role===role&&x.relation===arg.relation))return;
    const {action}=discharge(o,n,role);
    return role!==R.Site?action:{...action,site:{...n.site!,actionOwner:action.frame,
      attachmentClass:action.amount&&!action.amount.actionBinding?.preparation?"administration" as const:"procedure" as const}};
  }});
