import {requiresComplement} from "../../kernel";
import {boundedPort,lexicalVocabulary,tokenText,oneOf,declaredLexical,lexRead,lexCase,lexConst,deriveUnary,deriveBinary,literal,fromLeft,fromRight,slot} from "../../bounded";
import {sourceOccurrence} from "../../original-source";
import {is,isOneOf} from "../../kernel";
import {punctuationPort,hardBoundaryPort,independentDelimiter} from "./terminal";
import type {ControlMarker} from "../../domain";
import {lexWindow} from "../../lexical-equations";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {CONJUNCTIVE_COORDINATION_SURFACES,DISJUNCTIVE_COORDINATION_SURFACES,ACTION_SEQUENCE_MARKERS,
 REGIMEN_SEQUENCE_CONNECTOR_PHRASES,TRAILING_PHASE_RELATION_ADVERBS,durationSequenceWindow} from "../../../hpsg/lexical-classes";
type Kind=Exclude<ControlMarker["kind"],"boundary">;
interface Entry {readonly words:readonly string[];readonly kind:Kind;readonly postposed:boolean;readonly consequent:boolean}
const rows:Entry[]=[],seen=new Set<string>();
function entry(words:readonly string[],kind:Kind){
 const key=JSON.stringify([kind,...words]);if(seen.has(key))return;seen.add(key);rows.push({words,kind,consequent:kind==="then"&&words.length===1&&ACTION_SEQUENCE_MARKERS.has(words[0].replace(/:$/u,"")),postposed:kind==="then"&&words.length===1&&TRAILING_PHASE_RELATION_ADVERBS.has(words[0])});
}
for(const s of CONJUNCTIVE_COORDINATION_SURFACES)entry(s.split(/\s+/u),"and");
for(const s of DISJUNCTIVE_COORDINATION_SURFACES)entry(s.split(/\s+/u),"or");
// The lexer retains a heading colon on the final word. The heading
// changes orthography, not the selected sequential relation or its operands.
function sequence(parts:readonly string[]){
 entry(parts,"then");entry([...parts.slice(0,-1),parts[parts.length-1]+":"],"then");
}
for(const s of ACTION_SEQUENCE_MARKERS)sequence([s]);
for(const parts of REGIMEN_SEQUENCE_CONNECTOR_PHRASES)sequence(parts);
export const connectiveVocabulary=lexicalVocabulary<Entry,Token>(rows,r=>r.words,tokenText<Token>("canonical","lower"));
type Source=ReturnType<typeof sourceOccurrence>;
const bool=oneOf(false,true);
const spellingFacet={kind:oneOf("and","or","then"),postposed:bool,separate:bool};
function originalSource(id:string,rows:Entry[]){
 const table=lexicalVocabulary<Entry,Token>(rows,r=>r.words,tokenText<Token>("canonical","lower"));
 return requiresComplement(boundedPort<{kind:Kind;postposed:boolean;separate:boolean;consequent:boolean},ControlMarker>(id,{...spellingFacet,consequent:bool},declaredLexical(table,
  {consequent:lexRead("row","consequent"),kind:lexRead("row","kind"),postposed:lexRead("row","postposed"),separate:lexCase(lexRead("row","kind"),[["then",lexConst(true)]],lexConst(false))},{realize:({match,source}:{match:import("../../vocabulary").VocabularyMatch<Token,Entry>;source:Source})=>({
   kind:match.row.kind,sourceRange:source.range,key:[match.row.kind,source.first,source.last]
  })},{source:"occurrence",where:lexCase(lexRead("row","kind"),[["then",lexCase(lexWindow(durationSequenceWindow),[[true,lexConst(false)]],lexConst(true))]],lexConst(true))})));
}
const opensSuccessor=(r:Entry)=>r.kind==="then"&&!r.postposed;
/** Original positive prefix 'Then' opens a local right operand. A postfix
 * 'afterwards', an ordinary AND/OR, or duration-selected 'next' does not.
 * Disjoint original rows discharge exactly the same connective equations. */
export const originalSuccessor=originalSource("program.original-sequence-opener",rows.filter(opensSuccessor));
const other=originalSource("program.connective-atom",rows.filter(r=>!opensSuccessor(r)));
const original=boundedPort<{kind:Kind;postposed:boolean;separate:boolean},ControlMarker>("program.unpunctuated-connector",spellingFacet);
export const postposedSequence=boundedPort<{},ControlMarker>("program.postposed-sequence-adverb",{});
export const connectivePort=boundedPort<{kind:Kind;separate:boolean},ControlMarker>("program.original-connective",{kind:oneOf("and","or","then"),separate:bool});
/** Original connective dictionary, not a command to join. The same selected
 * operator is available to temporal, product, and clinical coordination.
 * Punctuation and negative list linkers are not aliases for positive AND. */
export const connectiveGrammar:GrammarFamily={
 lexicalPorts:[other,originalSuccessor],phraseRules:[
  ...[other,originalSuccessor].map(p=>deriveUnary({id:"connective.membership/"+p.id,input:p,out:original,assign:{kind:fromLeft("kind"),postposed:fromLeft("postposed"),separate:fromLeft("separate")},
    selectedInputs:"left",realize:(_f,m)=>m.value})),
  deriveUnary({id:"connective.postposed-sequence",input:original,out:postposedSequence,requires:[is(slot(original,"postposed"),true)],assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
  // A real sentence/semicolon can explicitly conjoin the two independent terms.
  // The hard delimiter and original AND remain distinct from choice and Then.
  deriveBinary({id:"connective.hard-conjunctive-boundary",left:hardBoundaryPort,right:original,out:independentDelimiter,
   rightRequires:[is(slot(original,"kind"),"and")],assign:{},selectedInputs:"both",realize:(_f,p,c)=>({...p.value,sourceEnd:c.value.sourceRange.end})}),
  deriveUnary({id:"connective.bare",input:original,out:connectivePort,assign:{kind:fromLeft("kind"),separate:fromLeft("separate")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"connective.punctuated",left:punctuationPort,right:original,out:connectivePort,
   leftRequires:[isOneOf(slot(punctuationPort,"kind"),"semicolon","comma")],assign:{kind:fromRight("kind"),separate:literal(true)},
   selectedInputs:"both",realize:(_f,p,c)=>({...c.value,sourceRange:{start:p.value.sourceStart,end:c.value.sourceRange.end},key:[p.value,c.value]})}),
  // A real sentence stop can introduce an overt successor, not turn a bare
  // conjunction or disjunction after punctuation into a durable phase.
  deriveBinary({id:"connective.sentence-initial-successor",left:punctuationPort,right:original,out:connectivePort,
   leftRequires:[is(slot(punctuationPort,"kind"),"sentence")],rightRequires:[is(slot(original,"kind"),"then")],
   assign:{kind:fromRight("kind"),separate:literal(true)},selectedInputs:"right",realize:(_f,_p,c)=>c.value})
 ]
};
