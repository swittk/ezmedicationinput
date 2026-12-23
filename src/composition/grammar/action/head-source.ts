import {AdviceForce, type AdviceFrame} from "../../../types";
import {ROUTE_TEXT} from "../../../maps";
import {normalizeTokenLower} from "../../../hpsg/lexical-classes";
import type {CompositionSourceContext} from "../../source-context";
import type {Source,LexicalHead} from "./terms";
import { actionPhraseSpan, medicationInstructionActionCodings, medicationInstructionActionCoding, isMedicationInstructionActivityOnlyAlias,
  resolveMedicationInstructionAction, definitionCanRepresentPrimaryAdministration } from "../../../instruction-action-terminology";
import { registeredMethodFeature } from "../../../hpsg/method-lexicon";
import { registerActionLexicalValence, registerIntrinsicActionDirective } from "../../../hpsg/action-binding";
export function sourceOf(ctx:CompositionSourceContext){
  const {tokens}=ctx,input=ctx.state.input;
  return (provider:string,i:number,j:number):Source=>{
    const first=tokens[i],last=tokens[j-1],range={start:first.sourceStart,end:last.sourceEnd};
    return Object.freeze({provider,first,last,range:Object.freeze(range),text:input.slice(range.start,range.end),input});
  };
}
export function lexicalActionHeadsAt(ctx:CompositionSourceContext,i:number,src:ReturnType<typeof sourceOf>,emit:(i:number,j:number,head:LexicalHead)=>void,extent:"unit"|"registered"="registered"){
  const {tokens,options,limit}=ctx,lower=normalizeTokenLower(tokens[i]);
    const max=extent==="unit"?1:actionPhraseSpan(lower,options,tokens,i,limit);
    let canonical="",canonicalComplete=true;
    for(let n=1;n<=max;n++){
      const part=normalizeTokenLower(tokens[i+n-1]);
      // Canonical normalization may erase punctuation. A missing lexical
      // token cannot silently extend this head into an adjacent sentence.
      // Exact authored multi-token aliases, including punctuation, still work.
      canonicalComplete &&= !!part;
      canonical+=(n===1?"":" ")+part;
      const source=src("action-vocabulary",i,i+n), seen=new Set<string>();
      for(const surface of canonicalComplete?[source.text,canonical]:[source.text]){
        const def=resolveMedicationInstructionAction(surface,options);
        if(!def || seen.has(def.code)) continue;
        seen.add(def.code);
        const frame:AdviceFrame={predicate:{lemma:def.code,semanticClass:def.semanticClass,display:def.display,i18n:def.i18n,
          realizer:def.realizer,realizerConfig:def.realizerConfig,codings:medicationInstructionActionCodings(def),semanticComponents:def.semanticComponents},
          coding:medicationInstructionActionCoding(def),force:def.defaultForce??AdviceForce.Sequence,args:[],span:source.range,
          sourceText:source.text,origin:"grammar"};
        const directive=registerIntrinsicActionDirective(frame,{head:source.range,
          ...(isMedicationInstructionActivityOnlyAlias(def,surface)?{activityForm:"nonfinite" as const}:{}),
          ...(def.safetyScopeTarget?{safetyScopeTarget:true as const}:{})});
        const method=def.administrationMethod ? {...registeredMethodFeature(def,def.code,
          definitionCanRepresentPrimaryAdministration(def)?"administration":"procedure",undefined,n),
          actionOwner:frame,sourceRange:source.range}:undefined;
        const code=def.methodRouteOverride??(!def.suppressMethodRouteHint?def.verbRouteHint:undefined);
        const route=code?{code,text:ROUTE_TEXT[code],sourceRange:source.range}:undefined;
        registerActionLexicalValence(frame,undefined,undefined,undefined,def,method?.headClass==="administration");
        const value:LexicalHead={source,frame,definition:def,directive,method,route,
          surfaceAuthority:surface===source.text?"authored":"normalized"};
        emit(i,i+n,value);
      }
    }
}
