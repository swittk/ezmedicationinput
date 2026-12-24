import {boundedPort,declaredLexical,deriveUnary,literal} from "../../bounded";
import {originalSegments,type VocabularyMatch} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import type {CompositionProgram} from "../../domain";
import type {GrammarFamily} from "../../family";
import {connectiveVocabulary} from "./markers";
import {hardBoundaryVocabulary,terminalDelimiters} from "./terminal";
import {completeCourse} from "./completion";
// Sentence punctuation only. An unresolved compound at a semicolon, a
// coordinated continuation, or a single qualified dose remains wholly editable.
const segments=originalSegments(hardBoundaryVocabulary,terminalDelimiters,connectiveVocabulary,{start:"sourceStart",end:"sourceEnd",enclosure:"openingScope",enclosureEnd:"end",cutEvidence:"exteriorSentenceStop",raw:"original",labelEndings:[":","："]});
const unknown=boundedPort<{},CompositionProgram>("program.original-uncoded-sentence",{},declaredLexical(segments,{},{realize:({match}:{match:VocabularyMatch<Token,boolean>})=>{
 const sourceRange={start:match.first.sourceStart,end:match.last.sourceEnd};return {key:[match],members:[{key:[match],sourceRange,uncoded:true,synsem:{head:{},valence:{},cont:{}}}],links:[]};
}}));
export const uncodedSentenceGrammar:GrammarFamily={lexicalPorts:[unknown],phraseRules:[deriveUnary({id:"program.retain-uncoded-sentence",input:unknown,out:completeCourse,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_s,m)=>m.value})]};
