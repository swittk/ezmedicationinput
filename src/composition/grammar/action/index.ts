export {actionLexicalReceipts} from "./lexicon";
export {clinicalActionPort,actionPortKey,actionLexicalPorts,type ClinicalAction} from "./terms";
import {binary,unary} from "../../kernel";
import {clinicalActionPort,headPort,nominalPort,articlePort,perDosePort,governorPort,routePort,
  type ClinicalAction,type LocalNominal,type Source} from "./terms";
import {AdviceArgumentRole as R,AdviceRelation as Rel, type AdviceArgument, type AdviceFrame} from "../../../types";
import {definitionCanRepresentPrimaryAdministration,acceptsElidedRepeatDose,isMedicationWithholdingHeadCandidate,
  medicationInstructionActionTypedWithholdingTarget} from "../../../instruction-action-terminology";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {relationHasSemanticClass} from "../../../relation-terminology";
import type {HpsgDoseFeature} from "../../../hpsg/signature";

function cover(a:Source,b:Source):Source {
  const range={start:a.range.start,end:b.range.end};
  return {...b,first:a.first,range,text:a.input.slice(range.start,range.end)};
}
/** The lexical argument profile determines what a head can actually take.
 * Projecting a typed nominal is independent of that decision. In particular
 * a temporal word is never consumed as an unmodelled administration Time. */
function receive(a:ClinicalAction,n:LocalNominal):ClinicalAction|undefined {
  const def=a.definition, profile=def.argumentParser, arg=n.argument;
  if(!a.head || a.directive.activityForm==="nonfinite")return;
  let role=arg.role;
  const prep=def.acceptsAmount && (def.semanticClass==="prepare" || !!def.procedural && def.definesDose && !definitionCanRepresentPrimaryAdministration(def));
  const repeat=def.semanticClass==="repeat" && acceptsElidedRepeatDose(def);
  const signed=!!def.argumentParserConfig?.medicationConditionEffect;
  if(n.dose){
    if(a.amount || a.repeatAmount || a.frame.args.some(x=>x.quantity && x.role===R.Amount) ||
       !(def.definesDose && def.acceptsAmount!==false || prep || repeat || signed))return;
    if(prep && profile==="mix-substance")role=R.Theme;
  }else if(n.site){
    if(a.site || !(def.applicationVerb || profile==="site" || profile==="site-relation" ||
      profile==="theme-destination-amount" || profile==="amount-material-destination" || def.primaryAdministrationHead ||
      a.method?.usesSiteRoute || def.semanticClass==="administration" && !!arg.relation))return;
    if(arg.relation && !relationHasSemanticClass(arg.relation,"locative"))return;
    if(profile==="theme-destination-amount" || profile==="amount-material-destination")role=R.Destination;
  }else if(role===R.Time || role===R.Activity){
    // Owned local event complement on a pure procedure, never an executable
    // temporal adjunct. The separate time family handles administration time.
    if(!def.procedural || a.amount && !a.amount.actionBinding?.preparation ||
       a.attachmentClass==="administration"&&!def.procedural || !n.governor || !arg.conceptId ||
       (arg.relation!==Rel.Before && arg.relation!==Rel.After && arg.relation!==Rel.During))return;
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
  if(!n.dose && a.frame.args.some(x=>x.role===role&&x.relation===arg.relation))return;
  const selected:AdviceArgument=role===arg.role?arg:{...arg,role};
  const f=a.frame, span={start:f.span.start,end:n.source.range.end};
  const frame=preserveSelectedActionOrigin(f,{...f,args:[...f.args,selected],span,sourceText:n.source.input.slice(span.start,span.end)});
  const directive={...a.directive,frame};
  const method=a.method?{...a.method,actionOwner:frame}:undefined;
  // Rebind the already selected local quantity to the immutable refined
  // head; it may never acquire a new lexical owner or be counted twice.
  const rebind=(dose:HpsgDoseFeature|undefined)=>dose?.actionBinding ?
    {...dose,actionBinding:{...dose.actionBinding,frame}}:dose;
  let amount=rebind(a.amount),repeatAmount=a.repeatAmount,withholding=a.withholding?{...a.withholding,frame}:undefined;
  if(n.dose){
    const d:HpsgDoseFeature={...n.dose,attachmentClass:prep||signed||repeat?"procedure":"administration",
      actionBinding:{frame,argument:selected,...(prep?{preparation:role===R.Theme?"theme" as const:"amount" as const}:{})}};
    if(repeat)repeatAmount={argument:selected,amount:d};else if(!signed)amount=d;
    const conditional=medicationInstructionActionTypedWithholdingTarget(def,frame.args)===true;
    if(conditional || isMedicationWithholdingHeadCandidate(def,true)&&medicationInstructionActionTypedWithholdingTarget(def,frame.args,true)===true){
      const dose={value:d.value,range:d.range,unit:d.unit};
      withholding={frame,target:{dose,sourceActionRanges:[span]},targetComplete:true,targetSource:selected.span?[selected.span]:[],
        ...(!conditional?{requiresNegation:true as const}:{})};
    }
  }
  const site=n.site&&role===R.Site?{...n.site,actionOwner:frame,
    attachmentClass:amount&&!amount.actionBinding?.preparation?"administration" as const:"procedure" as const}:a.site?{...a.site,actionOwner:frame}:undefined;
  return {...a,frame,directive,method,amount,site,repeatAmount,withholding,receipts:[...a.receipts??[],n]};
}
export const actionRules=[
  unary({id:"action.head",input:headPort,out:clinicalActionPort,apply:({value:h}):ClinicalAction|undefined=>{
    if(h.requiredConcepts?.length)return;
    return {head:h,receipts:[],frame:h.frame,directive:h.directive,definition:h.definition,method:h.method,route:h.route,
      attachmentClass:definitionCanRepresentPrimaryAdministration(h.definition)?"administration":"procedure"};
  }}),
  binary({id:"action.quantity-prefix",left:perDosePort,right:nominalPort,out:nominalPort,
    apply:({value:l},{value:n})=>n.dose&&!n.governor?{...n,source:cover(l,n.source),governor:l}:undefined}),
  binary({id:"action.nominal-determiner",left:articlePort,right:nominalPort,out:nominalPort,
    apply:({value:l},{value:n})=>!n.dose&&!n.governor&&n.source.first.sourceStart===n.argument.span?.start?
      {...n,source:cover(l,n.source)}:undefined}),
  binary({id:"action.governed-nominal",left:governorPort,right:nominalPort,out:nominalPort,
    apply:({value:g},{value:n})=>!n.dose&&!n.governor?
      {...n,source:cover(g.source,n.source),governor:g.source,argument:{...n.argument,relation:g.relation}}:undefined}),
  binary({id:"action.select-complement",left:clinicalActionPort,right:nominalPort,out:clinicalActionPort,
    apply:(l,r)=>receive(l.value,r.value)}),
  binary({id:"action.route",left:clinicalActionPort,right:routePort,out:clinicalActionPort,
    apply:({value:a},{value:r})=>a.method&&a.head&&(!a.route||a.route.code===r.route.code)?
      {...a,route:r.route,receipts:[...a.receipts??[],r.route]}:undefined})
];
