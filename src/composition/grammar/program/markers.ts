import {requiresComplement} from "../../kernel";
import {boundedPort,lexicalVocabulary,tokenText,oneOf,declaredLexical,lexRead,lexCase,lexConst,deriveUnary,deriveBinary,literal,fromLeft,fromRight,slot} from "../../bounded";
import {sourceOccurrence} from "../../original-source";
import {is,isOneOf} from "../../kernel";
import {punctuationPort,independentDelimiter} from "./terminal";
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
type Punctuation="comma"|"semicolon"|"sentence";
const punctuation=oneOf("comma","semicolon","sentence");
/** The original delimiter and following overt connective are recognized
 * together once. Consumers still choose which of those exact physical
 * sources belongs to an independent boundary or a continuing operand. */
const written=boundedPort<{punctuation:Punctuation;kind:Kind;postposed:boolean},{delimiter:Token;word:ControlMarker;whole:ControlMarker}>(
 "program.delimited-connective",{punctuation,kind:spellingFacet.kind,postposed:bool});
export const punctuatedSuccessor=boundedPort<{punctuation:Punctuation},ControlMarker>("coordinate.punctuated-sequence-onset",{punctuation});
/** Original connective dictionary, not a command to join. The same selected
 * operator is available to temporal, product, and clinical coordination.
 * Punctuation and negative list linkers are not aliases for positive AND. */
export const connectiveGrammar:GrammarFamily={
 lexicalPorts:[other,originalSuccessor],phraseRules:[
  ...[other,originalSuccessor].map(p=>deriveUnary({id:"connective.membership/"+p.id,input:p,out:original,assign:{kind:fromLeft("kind"),postposed:fromLeft("postposed"),separate:fromLeft("separate")},
    selectedInputs:"left",realize:(_f,m)=>m.value})),
  deriveUnary({id:"connective.postposed-sequence",input:original,out:postposedSequence,requires:[is(slot(original,"postposed"),true)],assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"connective.original-delimited-pair",left:punctuationPort,right:original,out:written,
   excludes:{left:{kind:"sentence"},right:{kind:"or"}},
   assign:{punctuation:fromLeft("kind"),kind:fromRight("kind"),postposed:fromRight("postposed")},selectedInputs:"both",
   realize:(_f,p,c)=>({delimiter:p.value,word:c.value,whole:{...c.value,sourceRange:{start:p.value.sourceStart,end:c.value.sourceRange.end},key:[p.value,c.value]}})}),
  deriveUnary({id:"connective.hard-conjunctive-boundary",input:written,out:independentDelimiter,
   requires:[isOneOf(slot(written,"punctuation"),"sentence","semicolon"),is(slot(written,"kind"),"and")],assign:{},selectedInputs:"left",
   realize:(_f,c)=>({...c.value.delimiter,sourceEnd:c.value.word.sourceRange.end})}),
  deriveUnary({id:"connective.bare",input:original,out:connectivePort,assign:{kind:fromLeft("kind"),separate:fromLeft("separate")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveUnary({id:"connective.punctuated",input:written,out:connectivePort,
   requires:[isOneOf(slot(written,"punctuation"),"semicolon","comma")],assign:{kind:fromLeft("kind"),separate:literal(true)},
   selectedInputs:"left",realize:(_f,c)=>c.value.whole}),
  // The sentence-introducing succession is the actual Then; only a true
  // prefix successor (not "afterwards") can also open its right operand.
  deriveUnary({id:"connective.sentence-initial-successor",input:written,out:connectivePort,
   requires:[is(slot(written,"punctuation"),"sentence"),is(slot(written,"kind"),"then")],
   assign:{kind:literal("then"),separate:literal(true)},selectedInputs:"left",realize:(_f,c)=>c.value.word}),
  deriveUnary({id:"connective.punctuated-sequence-onset",input:written,out:punctuatedSuccessor,
   requires:[is(slot(written,"kind"),"then"),is(slot(written,"postposed"),false)],assign:{punctuation:fromLeft("punctuation")},selectedInputs:"left",realize:(_f,c)=>c.value.whole})
 ]
};
