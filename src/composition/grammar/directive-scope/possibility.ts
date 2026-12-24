import {preserveSelectedActionOrigin} from "../../../action-origin";
import {openHeadLayout,type OpenHeadFacet} from "../action/certified-ports";
import type {LexicalHead} from "../action/terms";
import {ACTION_DIRECTIVE_PREFIXES,ACTION_DIRECTIVE_SUBJECTS} from "../../../hpsg/lexical-classes";
import {AdviceModality,type AdviceFrame} from "../../../types";
import {boundedPort,declaredLexical,lexicalVocabulary,tokenText,deriveUnary,slot,oneOf,lexRead} from "../../bounded";
import type {Token} from "../../../parser-state";
import {requiresComplement,is} from "../../kernel";
import type {Source} from "../action/terms";
const optional=new Set([AdviceModality.May,AdviceModality.Might,AdviceModality.Can,AdviceModality.Could]);
const licensed=ACTION_DIRECTIVE_PREFIXES.filter(p=>p.modality&&!p.polarity&&!p.complement);
// A patient subject is licensed by the original directive-prefix grammar,
// not by a particular finding, locale, or downstream action.
type Mode="permission"|"direction";
const forms:((typeof licensed)[number]&{mode:Mode})[]=[];
for(const p of licensed){
 const mode:Mode=optional.has(p.modality!)?"permission":"direction";
 forms.push({...p,mode});for(const subject of ACTION_DIRECTIVE_SUBJECTS)forms.push({...p,mode,parts:[subject,...p.parts]});
}
const vocabulary=lexicalVocabulary<typeof forms[number],Token>(forms,p=>p.parts,tokenText<Token>("canonical","lower"));
const modes=oneOf("permission","direction");
export type ModalOperator={readonly mode:Mode;readonly source:Source;readonly modality:AdviceModality;readonly force:typeof licensed[number]["force"]};
/** The operator requires its own original finite complement. Its registered
 * force, not the mere presence of a modal, decides whether use is optional. */
export const modalOperator=requiresComplement(boundedPort<{mode:Mode},ModalOperator>("directive.modal-operator",{mode:modes},declaredLexical(vocabulary,{mode:lexRead("row","mode")},
 {realize:({source,match}:{source:Source;match:import("../../vocabulary").VocabularyMatch<Token,typeof forms[number]>})=>({source,mode:match.row.mode,modality:match.row.modality!,force:match.row.force})},{source:"occurrence"})));

export const possibility=boundedPort<{},ModalOperator>("directive.original-possibility",{});
export const permissionOperator=deriveUnary({id:"directive.possibility-operator",input:modalOperator,out:possibility,requires:[is(slot(modalOperator,"mode"),"permission")],assign:{},selectedInputs:"left",realize:(_f,o)=>o.value});

/** Change only the force of the original selected head. Every argument and
 * scope continues to refer to that source occurrence. */
export function modalFrame(op:ModalOperator,original:AdviceFrame){
 const input=op.source.input,span={start:op.source.range.start,end:original.span.end};
 return preserveSelectedActionOrigin(original,{...original,span,sourceText:input.slice(span.start,span.end),force:op.force??original.force,modality:op.modality});
}
export function qualifiedHead<T extends LexicalHead>(op:ModalOperator,h:T):T{
 const range={start:op.source.range.start,end:h.source.range.end};
 const source={...h.source,first:op.source.first,range,text:h.source.input.slice(range.start,range.end)};
 const frame=modalFrame(op,h.frame);
 return {...h,source,permission:op.mode==="permission"?op.source:undefined,frame,directive:{...h.directive,frame}};
}

export const finiteModalHead=boundedPort<OpenHeadFacet&{mode:Mode},LexicalHead>("directive-scope.modal-predicate",{...openHeadLayout,mode:modes});
