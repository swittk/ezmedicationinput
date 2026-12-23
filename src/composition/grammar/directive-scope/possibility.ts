import {ACTION_DIRECTIVE_PREFIXES} from "../../../hpsg/lexical-classes";
import {AdviceModality} from "../../../types";
import {boundedPort,declaredLexical,lexicalVocabulary,tokenText} from "../../bounded";
import type {Token} from "../../../parser-state";
import {requiresComplement} from "../../kernel";
import type {Source} from "../action/terms";
const optional=new Set([AdviceModality.May,AdviceModality.Might,AdviceModality.Can,AdviceModality.Could]);
const licensed=ACTION_DIRECTIVE_PREFIXES.filter(p=>p.modality&&optional.has(p.modality)&&!p.polarity&&!p.complement);
const vocabulary=lexicalVocabulary<typeof licensed[number],Token>(licensed,p=>p.parts,tokenText<Token>("canonical","lower"));
export type Possibility={readonly source:Source;readonly modality:AdviceModality;readonly force:typeof licensed[number]["force"]};
/** A possibility operator requires its own original complement. It is not
 * an independently executable action, negation or mandatory future time. */
export const possibility=requiresComplement(boundedPort<{},Possibility>("directive.original-possibility",{},declaredLexical(vocabulary,{},
 {realize:({source,match}:{source:Source;match:import("../../vocabulary").VocabularyMatch<Token,typeof licensed[number]>})=>({source,modality:match.row.modality!,force:match.row.force})},{source:"occurrence"})));
