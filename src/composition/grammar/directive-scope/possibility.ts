import {preserveSelectedActionOrigin} from "../../../action-origin";
import type {LexicalHead} from "../action/terms";
import {ACTION_DIRECTIVE_PREFIXES,ACTION_DIRECTIVE_SUBJECTS} from "../../../hpsg/lexical-classes";
import {AdviceModality,type AdviceFrame} from "../../../types";
import {boundedPort,declaredLexical,lexicalVocabulary,tokenText,deriveUnary,deriveBinary,fromLeft,fromRight,slot,oneOf,lexRead} from "../../bounded";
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
 forms.push({...p,mode});
}
const vocabulary=lexicalVocabulary<typeof forms[number],Token>(forms,p=>p.parts,tokenText<Token>("canonical","lower"));
const modes=oneOf("permission","direction");
export type ModalOperator={readonly mode:Mode;readonly source:Source;readonly modality:AdviceModality;readonly force:typeof licensed[number]["force"]};
/** The operator requires its own original finite complement. Its registered
 * force, not the mere presence of a modal, decides whether use is optional. */
export const modalOperator=requiresComplement(boundedPort<{mode:Mode},ModalOperator>("directive.modal-operator",{mode:modes},declaredLexical(vocabulary,{mode:lexRead("row","mode")},
 {realize:({source,match}:{source:Source;match:import("../../vocabulary").VocabularyMatch<Token,typeof forms[number]>})=>({source,mode:match.row.mode,modality:match.row.modality!,force:match.row.force})},{source:"occurrence"})));

const people=lexicalVocabulary([...ACTION_DIRECTIVE_SUBJECTS],w=>[w],tokenText<Token>("canonical","lower"));
export const directiveAddressee=requiresComplement(boundedPort<{},Source>("directive.overt-addressee",{},declaredLexical(people,{},lexRead("source"),{source:"occurrence"})));
export const selectedModal=boundedPort<{mode:Mode},ModalOperator>("directive.selected-modal",{mode:modes});
function prefixed(source:Source,body:Source):Source{
 const range={start:source.range.start,end:body.range.end};return {...body,range,first:source.first,get text(){return body.input.slice(range.start,range.end);}};
}
export function addressedHead<T extends LexicalHead>(who:Source,h:T):T{
 const source=prefixed(who,h.source),frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span:{start:who.range.start,end:h.frame.span.end},sourceText:source.text});
 return {...h,source,frame,directive:{...h.directive,frame}};
}
// Address is independent of the modal force. Recognize the person once,
// never synthesize a lexical entry for each subject × modality combination.
export const selectedModalRules=[
 deriveUnary({id:"directive.original-modal",input:modalOperator,out:selectedModal,assign:{mode:fromLeft("mode")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveBinary({id:"directive.addressed-modal",left:directiveAddressee,right:modalOperator,out:selectedModal,assign:{mode:fromRight("mode")},selectedInputs:"both",realize:(_f,p,m)=>({...m.value,source:prefixed(p.value,m.value.source)})})
];
export const possibility=boundedPort<{},ModalOperator>("directive.original-possibility",{});
export const permissionOperator=deriveUnary({id:"directive.possibility-operator",input:selectedModal,out:possibility,requires:[is(slot(selectedModal,"mode"),"permission")],assign:{},selectedInputs:"left",realize:(_f,o)=>o.value});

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
