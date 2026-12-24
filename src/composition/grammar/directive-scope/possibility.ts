import {preserveSelectedActionOrigin} from "../../../action-origin";
import {openHeadLayout,type OpenHeadFacet} from "../action/certified-ports";
import type {LexicalHead} from "../action/terms";
import {ACTION_DIRECTIVE_PREFIXES,ACTION_DIRECTIVE_SUBJECTS} from "../../../hpsg/lexical-classes";
import {AdviceModality} from "../../../types";
import {boundedPort,declaredLexical,lexicalVocabulary,tokenText} from "../../bounded";
import type {Token} from "../../../parser-state";
import {requiresComplement} from "../../kernel";
import type {Source} from "../action/terms";
const optional=new Set([AdviceModality.May,AdviceModality.Might,AdviceModality.Can,AdviceModality.Could]);
const licensed=ACTION_DIRECTIVE_PREFIXES.filter(p=>p.modality&&optional.has(p.modality)&&!p.polarity&&!p.complement);
// A patient subject is licensed by the original directive-prefix grammar,
// not by a particular finding, locale, or downstream action.
const forms=licensed.flatMap(p=>[p,...Array.from(ACTION_DIRECTIVE_SUBJECTS,subject=>({...p,parts:[subject,...p.parts]}))]);
const vocabulary=lexicalVocabulary<typeof licensed[number],Token>(forms,p=>p.parts,tokenText<Token>("canonical","lower"));
export type Possibility={readonly source:Source;readonly modality:AdviceModality;readonly force:typeof licensed[number]["force"]};
/** A possibility operator requires its own original complement. It is not
 * an independently executable action, negation or mandatory future time. */
export const possibility=requiresComplement(boundedPort<{},Possibility>("directive.original-possibility",{},declaredLexical(vocabulary,{},
 {realize:({source,match}:{source:Source;match:import("../../vocabulary").VocabularyMatch<Token,typeof licensed[number]>})=>({source,modality:match.row.modality!,force:match.row.force})},{source:"occurrence"})));

/** Change only the force of the original selected head. Every argument and
 * scope continues to refer to that source occurrence. */
export function qualifiedHead<T extends LexicalHead>(op:Possibility,h:T):T{
 const range={start:op.source.range.start,end:h.source.range.end},span={start:range.start,end:h.frame.span.end};
 const source={...h.source,first:op.source.first,range,text:h.source.input.slice(range.start,range.end)};
 const frame=preserveSelectedActionOrigin(h.frame,{...h.frame,span,sourceText:h.source.input.slice(span.start,span.end),force:op.force??h.frame.force,modality:op.modality});
 return {...h,source,permission:op.source,frame,directive:{...h.directive,frame}};
}

export const possibleHead=boundedPort<OpenHeadFacet,LexicalHead>("directive-scope.modal-predicate",openHeadLayout);
