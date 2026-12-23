import type {GrammarFamily} from "../../family";
import {timedMemberPort} from "../temporal/values";
import { binary, field, is, port, recordPort, unary } from "../../kernel";
import { keyParts, markerPort, memberPort, type CompositionMember, type ControlMarker } from "../../domain";
import { selectedQuantityFreeCare } from "../action/care";
import { clinicalActionPort, type ClinicalAction } from "../action";
import { affirmativeProcedure } from "../../../hpsg/action-binding";
import { AdviceRelation, type AdviceFrame } from "../../../types";
import type { HpsgSynsem, HpsgInstructionFeature, HpsgInstructionCoordination, HpsgInstructionRelation } from "../../../hpsg/signature";

/** A local list records its original finite heads and actual connective
 * daughters. Its aggregate has no independently executable Amount or Time. */
interface Care { readonly first:ClinicalAction; readonly last:ClinicalAction; readonly link?:ControlMarker;
  readonly previous?:Care; readonly size:number }
const care=recordPort<Care>("procedure.list",{first:true,last:true,link:true,previous:true,size:true});
const marked=port<{body:Care;link:ControlMarker}>("procedure.connector",v=>[v.body,v.link]);
const measuredMarker=port<{med:CompositionMember;link:ControlMarker}>("procedure.following",v=>[v.med,v.link]);
const step=port<ClinicalAction>("procedure.step",a=>[a]);
const local=field(clinicalActionPort,"procedure.finite",a=>affirmativeProcedure(a.frame,a.definition) &&
  !a.directive.dependent && a.directive.activityForm!=="nonfinite" && (!a.withholding || !!a.withholding.requiresNegation) &&
  !a.repeatAmount && (!a.amount || !!a.amount.actionBinding?.preparation) && a.definition.semanticClass!=="repeat");
const listMarker=field(markerPort,"procedure.ordered-link",m=>m.kind==="and" || m.kind==="then" || !!m.listDelimiter);
const grouped=field(care,"procedure.multiple",c=>c.size>1);
// A selected independent dose must already have its own actual beneficiary.
// An unrelated preparation Amount cannot silently become this dose.
const measured=field(memberPort,"procedure.measured",m=>m.administration!==undefined &&
  m.synsem.valence.instructionActions?.length===1 && !m.synsem.cont.scopedAdministrations?.length);
function connect(a:AdviceFrame,link:ControlMarker,b:AdviceFrame,
    coords:HpsgInstructionCoordination[],rels:HpsgInstructionRelation[]):void{
  if(link.kind==="then")rels.push({kind:AdviceRelation.Then,from:{action:a,sourceRange:a.span},
    to:{action:b,sourceRange:b.span},sourceRange:link.sourceRange});
  else if(link.kind==="and" || link.listDelimiter) coords.push({left:a,right:b,coordination:"conjunction",sourceRange:link.sourceRange,...(link.listDelimiter?{implicit:true as const}:{})});
}
function sharedLocus(chain:readonly Care[]) {
  let locus:ClinicalAction["site"];
  for(const {last:a} of chain){
    if(!a.site)continue;
    if(locus || !a.site.treatmentLocus || a.site.actionOwner!==a.frame ||
       a.site.attachmentClass!=="procedure" || a.site.administrationOwner || a.site.coordination)return;
    locus=a.site;
  }
  return locus;
}
function publish(c:Care, external?:{med:CompositionMember;link:ControlMarker;first:boolean}):CompositionMember {
  const chain=new Array<Care>(c.size);
  let n:Care|undefined=c;for(let i=c.size-1;n;--i,n=n.previous)chain[i]=n;
  const frames=chain.map(p=>p.last.frame), directives=chain.map(p=>p.last.directive), coords:HpsgInstructionCoordination[]=[],rels:HpsgInstructionRelation[]=[];
  const rows:HpsgInstructionFeature[]=frames.map(frame=>({frames:[frame],attachment:"independent" as const,text:frame.sourceText,wordingIntent:"selected-action-or-source" as const}));
  for(let i=1;i<chain.length;i++)connect(frames[i-1],chain[i].link!,frames[i],coords,rels);
  const left=c.first.frame.span.start,right=c.last.frame.span.end;
  if(!external)return {temporalBoundary:{before:c.first.frame,after:c.last.frame},sourceRange:{start:left,end:right},key:[c],synsem:{head:{},valence:{instructionActions:frames,
    instructionDirectives:directives,instructions:rows,instructionCoordinations:coords,
    ...(chain.every(step=>selectedQuantityFreeCare(step.last))?{instructionOnlyActions:frames}:{})},cont:{instructionRelations:rels}}};
  const {med,link,first}=external,s=med.synsem,v=s.valence,owner=med.administration!.owner;
  if(first)connect(owner,link,frames[0],coords,rels);
  else connect(frames[frames.length-1],link,owner,coords,rels);
  // The medication's own binding, site, route, dates and repeat count are
  // carried unchanged. Procedure-local sites remain on their original frames.
  // Only an original, explicitly registered preparation locus can supply a
  // missing Site to the following selected application. Multiple site heads,
  // ordinary anatomy, reverse order, or an explicit recipient never donate.
  const locus=!first && !v.site && s.head.method?.actionOwner===owner && s.head.method.applicationVerb
    ? sharedLocus(chain) : undefined;
  const site=locus ? {...locus,administrationOwner:owner,attachmentClass:"administration" as const} : v.site;
  const join=<T>(a:readonly T[],b:readonly T[])=>first?[...b,...a]:[...a,...b];
  const synsem:HpsgSynsem={...s,valence:{...v,site,instructionOnlyActions:undefined,instructionActions:join(frames,v.instructionActions??[]),
    instructionDirectives:join(directives,v.instructionDirectives??[]),instructions:join(rows,v.instructions??[]),
    instructionCoordinations:join(coords,v.instructionCoordinations??[])},
    cont:{...s.cont,instructionRelations:join(rels,s.cont.instructionRelations??[])}};
  return {administration:med.administration,temporalBoundary:first ? {before:med.temporalBoundary?.before,after:c.last.frame} : {before:c.first.frame,after:med.temporalBoundary?.after},key:[c,link,...keyParts(med.key),first],sourceRange:{start:first?med.sourceRange.start:left,end:first?right:med.sourceRange.end},synsem};
}
export const procedureRules=[
  unary({id:"procedure.untimed-step",input:clinicalActionPort,out:step,requires:[is(local,true)],apply:a=>a.value}),
  unary({id:"procedure.timed-step",input:timedMemberPort,out:step,
    apply:m=>m.value.selectedAction?.localSchedule?m.value.selectedAction:undefined}),
  unary({id:"procedure.independent-action",input:step,out:care,apply:({value:a})=>({first:a,last:a,size:1})}),
  binary({id:"procedure.local-link",left:care,right:markerPort,out:marked,rightRequires:[is(listMarker,true)],
    apply:(a,l)=>({body:a.value,link:l.value})}),
  binary({id:"procedure.local-action",left:marked,right:step,out:care,
    apply:({value:{body,link}},{value:b})=>link.kind==="boundary"&&!link.listDelimiter?undefined:({first:body.first,last:b,size:body.size+1,previous:body,link})}),
  unary({id:"procedure.group-member",input:care,out:memberPort,requires:[is(grouped,true)],
    apply:c=>publish(c.value)}),
  binary({id:"procedure.closed-boundary",left:care,right:markerPort,out:marked,
    apply:({value:c},{value:l})=>l.kind==="boundary"&&!l.listDelimiter?{body:c,link:l}:undefined}),
  binary({id:"procedure.before-measured",left:marked,right:memberPort,out:memberPort,rightRequires:[is(measured,true)],
    apply:({value:{body,link}},med)=>link.kind==="boundary"&&!link.listDelimiter && (!body.first.site?.treatmentLocus || !med.value.synsem.head.method?.applicationVerb) ? undefined : publish(body,{med:med.value,link,first:false})}),
  binary({id:"procedure.after-medication-link",left:memberPort,right:markerPort,out:measuredMarker,
    leftRequires:[is(measured,true)],rightRequires:[is(listMarker,true)],apply:(med,m)=>({med:med.value,link:m.value})}),
  binary({id:"procedure.after-medication",left:measuredMarker,right:care,out:memberPort,
    apply:({value:{med,link}},c)=>publish(c.value,{med,link,first:true})})
];

export const procedureGrammar: GrammarFamily = {lexicalPorts:[], lexicalReceipts:()=>[], phraseRules:procedureRules};
