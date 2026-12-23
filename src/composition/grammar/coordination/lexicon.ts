import { lexeme, port } from "../../kernel";
import type { CompositionSourceContext } from "../../source-context";
import { resolveCourseLanguage } from "../../../localization-registry";
import { inferMedicationLocale } from "../../../locale-detection";
type Token=CompositionSourceContext["tokens"][number];
type Anchor={readonly first:Token;readonly last:Token};
export const header=port<Anchor>("coordination.explicit-choice-header",s=>[s.first,s.last]);
export const coordinationPorts=[header];
export function coordinationReceipts(context:CompositionSourceContext){
  const {tokens,limit,state,options}=context,out=[];
  const prefix=resolveCourseLanguage(options?.locale??inferMedicationLocale(state.input),options?.i18n).choicePrefix.trim().toLowerCase();
  for(let i=0;i<limit;i++){const first=tokens[i];
    if(!prefix||state.input.slice(first.sourceStart,first.sourceStart+prefix.length).toLowerCase()!==prefix)continue;
    const end=first.sourceStart+prefix.length;let j=i;
    while(j<limit&&tokens[j].sourceEnd<end)j++;
    if(j<limit&&tokens[j].sourceEnd===end){const proof=Object.freeze({first,last:tokens[j]});out.push(lexeme(header,i,j+1,proof,proof));}
  }return out;
}
