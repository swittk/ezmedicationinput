import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import type {Source,LocalNominal} from "./terms";
const table=lexicalVocabulary<{words:string[]},Token>([...INSTRUCTION_NOMINAL_ARTICLES].map(s=>({words:lexInput(s).map(t=>t.lower)})).filter(x=>x.words.length),r=>r.words,tokenText<Token>("lower"));
export const article=boundedPort<{},Source>("nominal.article",{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"}));
export function declareArticle(s:Source,n:LocalNominal){const range={start:s.range.start,end:n.source.range.end};return {...n,source:{...n.source,first:s.first,range,text:s.input.slice(range.start,range.end)}};}
