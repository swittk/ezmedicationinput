import type { AdviceArgument, AdviceFrame, AdviceRelation, MedicationInstructionActionDefinition } from "../../../types";
import { resolveActionRelationSurfaceCandidates } from "../../../relation-terminology";
import { AdviceArgumentRole } from "../../../types";
import type { HpsgClauseContext } from "../../../hpsg/rule-context";
import type { ActionValenceSelection } from "../../../hpsg/action-valence";
import type { HpsgDoseFeature, HpsgInstructionDirective, HpsgInstructionWithholdingDaughter,
  HpsgMethodFeature, HpsgRouteFeature, HpsgSign, HpsgSiteFeature } from "../../../hpsg/signature";
import { prepareInstructionCandidates } from "../../../hpsg/procedural-context";
import { intrinsicActionDirective } from "../../../hpsg/action-binding";
import { exactSourceTokenIndex } from "../../../hpsg/source-ranges";
import { methodLexicalRule, routeLexicalRule } from "../../../hpsg/rules/core-rules";
import { siteLexicalRule, bareSiteLexicalRule } from "../../../hpsg/rules/site-rules";
import { isPerDoseMarker, normalizeTokenLower } from "../../../hpsg/lexical-classes";
import { binary, lexeme, port, unary, type Lexeme, type SemanticKey } from "../../kernel";

/** A single original lexical Action whose selected arguments have each been
 * discharged. Neither a sibling medication nor a procedure can fill those
 * slots: their identity, not their wording or quantity, is the equation. */
export interface ClinicalAction {
  readonly frame: AdviceFrame;
  readonly directive: HpsgInstructionDirective;
  readonly definition: MedicationInstructionActionDefinition;
  readonly attachmentClass: ActionValenceSelection["attachmentClass"];
  readonly amount?: HpsgDoseFeature;
  readonly method?: HpsgMethodFeature;
  readonly route?: HpsgRouteFeature;
  readonly site?: HpsgSiteFeature;
  readonly withholding?: HpsgInstructionWithholdingDaughter;
}
export function actionPortKey(a: ClinicalAction): SemanticKey {
  return [a.frame,a.directive,a.definition,a.attachmentClass,a.amount??null,a.method??null,
    a.route??null,a.site??null,a.withholding??null];
}
export const clinicalActionPort = port<ClinicalAction>("action.closed", actionPortKey);

interface ActionPlan { readonly head: ClinicalAction; readonly args: readonly AdviceArgument[] }
interface OpenAction {
  readonly plan: ActionPlan;
  readonly index: number;
  readonly amount?: HpsgDoseFeature;
  readonly site?: HpsgSiteFeature;
}
interface Argument {
  readonly owner: AdviceFrame;
  readonly value: AdviceArgument;
  readonly governor?: object;
  readonly amount?: HpsgDoseFeature;
  readonly site?: HpsgSiteFeature;
}
const openPort = port<OpenAction>("action.saturating", v=>[v.plan,v.index,v.amount??null,v.site??null]);
const argPort = port<Argument>("action.complement", v=>[v.owner,v.value,v.amount??null,v.site??null,v.governor??null]);
const quantityPrefix = port<object>("action.amount-marker", v=>[v]);
const routePort = port<HpsgRouteFeature>("action.route", v=>[v]);
const relationPort=port<{kind:AdviceRelation;source:object}>("action.argument-governor", v=>[v.kind,v.source]);
export const actionLexicalPorts=[openPort,argPort,routePort,quantityPrefix,relationPort];
export const actionRules = [
  binary({id:"action.governed-complement",left:relationPort,right:argPort,out:argPort,
    index:{left:l=>l.value.kind,right:r=>r.value.value.relation},
    apply:(l,r)=>!r.value.governor && l.value.kind===r.value.value.relation ? {...r.value,governor:l.value.source} : undefined}),
  binary({id:"action.amount-marker",left:quantityPrefix,right:argPort,out:argPort,
    apply:(l,r)=>r.value.amount && !r.value.governor ? {...r.value,governor:l.value} : undefined}),
  binary({id:"action.discharge-complement",left:openPort,right:argPort,out:openPort,
    index:{ left:({value:v})=>v.plan.args[v.index],right:({value:v})=>v.value },
    apply:({value:left},{value:right})=>{
      const expected=left.plan.args[left.index];
      if (expected!==right.value || left.plan.head.frame!==right.owner ||
          (left.amount && right.amount) || (left.site && right.site)) return;
      return {plan:left.plan,index:left.index+1,amount:right.amount??left.amount,site:right.site??left.site};
    }}),
  unary({id:"action.saturated", input:openPort,out:clinicalActionPort,
    apply:({value:v})=>v.index===v.plan.args.length ? {...v.plan.head,amount:v.amount,site:v.site} : undefined}),
  binary({id:"action.explicit-route",left:clinicalActionPort,right:routePort,out:clinicalActionPort,
    apply:({value:a},{value:route})=>a.method && (!a.route || a.route.code===route.code) ? {...a,route} : undefined})
];

type Receipt = Lexeme<{kind:AdviceRelation;source:object}> | Lexeme<OpenAction> | Lexeme<Argument> | Lexeme<object> | Lexeme<HpsgRouteFeature>;
const siteProviders=[siteLexicalRule(),bareSiteLexicalRule()];
const routes=routeLexicalRule();

/** Registered provider valences supply the head and original nominal
 * occurrences, never a pre-composed sequence or course. Separate lexical
 * readings are all offered, even at the same interval. */
export function actionLexicalReceipts(context: HpsgClauseContext): Receipt[] {
  const out:Receipt[]=[];
  const at=(offset:number)=>exactSourceTokenIndex(context.tokens,"starts",offset);
  const until=(offset:number)=>{const i=exactSourceTokenIndex(context.tokens,"ends",offset);return i<0?-1:i+1;};
  const sites=new Map<number,HpsgSign[]>();
  // Index the original named sites by their noun end; a fronted locative is
  // kept in the same lexical provider sign instead of re-read from tokens.
  for(let start=0;start<context.limit;start++){
    const token=context.tokens[start];
    for(const kind of resolveActionRelationSurfaceCandidates(normalizeTokenLower(token)))
      out.push(lexeme<{kind:AdviceRelation;source:object}>(relationPort,start,start+1,{kind,source:token},token));
    for(const r of routes.match(context,start)) if(r.synsem.head.route)
      out.push(lexeme(routePort,start,r.span.end,r.synsem.head.route,r));
    if(isPerDoseMarker(normalizeTokenLower(context.tokens[start]))) {
      const source=context.tokens[start];out.push(lexeme<object>(quantityPrefix,start,start+1,source,source));
    }
    for(const provider of siteProviders) for(const r of provider.match(context,start)) if(r.synsem.valence.site){
      const end=r.span.end,row=sites.get(end);if(row)row.push(r);else sites.set(end,[r]);
    }
  }
  for(const selection of prepareInstructionCandidates(context).actions){
    const {frame,definition}=selection,directive=intrinsicActionDirective(frame);
    if(!definition || !directive || directive.frame!==frame) continue;
    const start=at(directive.head.start),end=until(directive.head.end);
    if(start<0 || end<=start) continue;
    const args:AdviceArgument[]=[];
    let invalid=false;
    for(const c of selection.complements){
      if(!c.span || !c.argument.span || c.argument.span.start!==c.span.start || c.argument.span.end!==c.span.end){invalid=true;break;}
      args.push(c.argument);
    }
    if(invalid)continue;
    // The original frame retains semantic argument ordering (a Site may
    // precede its Amount there). Daughters consume only authored order.
    args.sort((a,b)=>a.span!.start-b.span!.start || b.span!.end-a.span!.end);
    const amount=selection.dose?.actionBinding?.frame===frame?selection.dose:undefined;
    for(const arg of args) {
      const left=at(arg.span!.start),right=until(arg.span!.end);
      if(left<0 || right<=left) continue;
      const value:Argument={owner:frame,value:arg,amount:amount?.actionBinding?.argument===arg?amount:undefined};
      out.push(lexeme<Argument>(argPort,left,right,value,arg));
      if(arg.role===AdviceArgumentRole.Site) for(const sign of sites.get(right)??[]){
        const site=sign.synsem.valence.site!;
        if(sign.span.start>left || site.actionOwner && site.actionOwner!==frame ||
           site.range && (site.range.end!==arg.span!.end || site.range.start>arg.span!.start)) continue;
        out.push(lexeme<Argument>(argPort,sign.span.start,right,{...value,site},sign,1));
      }
    }
    const sourceHead={frame,directive,definition,attachmentClass:selection.attachmentClass};
    const submit=(head:ClinicalAction,source:object,score:number)=>{
      const plan={head,args};out.push(lexeme<OpenAction>(openPort,start,end,{plan,index:0},source,score));
    };
    // A method reading belongs only to the actual registered Action on its
    // original head. A free lexical action reading is also retained.
    submit(sourceHead,frame,0);
    for(const sign of methodLexicalRule(selection).match(context,start)) {
      if(sign.span.end!==end || !sign.synsem.head.method || (sign.synsem.valence.instructionActions?.indexOf(frame) ?? -1) < 0) continue;
      const withholding=sign.synsem.valence.instructionWithholding?.find(h=>h.frame===frame);
      submit({...sourceHead,method:sign.synsem.head.method,route:sign.synsem.head.route,withholding},sign,1);
    }
  }
  return out;
}
