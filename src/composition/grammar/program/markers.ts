import {boundedPort,lexicalVocabulary,tokenText,oneOf,mappedLexical,deriveUnary,deriveBinary,fromLeft,fromRight,slot} from "../../bounded";
import {originalMatch,sourceOccurrence} from "../../original-source";
import {isOneOf} from "../../kernel";
import {punctuationPort} from "./terminal";
import type {ControlMarker} from "../../domain";
import type {CompositionSourceContext} from "../../source-context";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {CONJUNCTIVE_COORDINATION_SURFACES,DISJUNCTIVE_COORDINATION_SURFACES,ACTION_SEQUENCE_MARKERS,
 REGIMEN_SEQUENCE_CONNECTOR_PHRASES,sequenceOwnedByDuration} from "../../../hpsg/lexical-classes";
type Kind=Exclude<ControlMarker["kind"],"boundary">;
interface Entry {readonly words:readonly string[];readonly kind:Kind}
const rows:Entry[]=[],seen=new Set<string>();
function entry(words:readonly string[],kind:Kind){
 const key=JSON.stringify([kind,...words]);if(seen.has(key))return;seen.add(key);rows.push({words,kind});
}
for(const s of CONJUNCTIVE_COORDINATION_SURFACES)entry(s.split(/\s+/u),"and");
for(const s of DISJUNCTIVE_COORDINATION_SURFACES)entry(s.split(/\s+/u),"or");
for(const s of ACTION_SEQUENCE_MARKERS)entry([s],"then");
for(const parts of REGIMEN_SEQUENCE_CONNECTOR_PHRASES)entry(parts,"then");
const vocab=lexicalVocabulary<Entry,Token>(rows,r=>r.words,tokenText<Token>("canonical","lower"));
type Source=ReturnType<typeof sourceOccurrence>;
const original=boundedPort<{kind:Kind},ControlMarker>("program.connective-atom",{kind:oneOf("and","or","then")},mappedLexical(vocab,(m,_ctx:CompositionSourceContext,source:Source)=>({
 facet:{kind:m.row.kind},value:{kind:m.row.kind,sourceRange:source.range,key:[m.row.kind,source.first,source.last]}
}),{offsets:[1,-1,-2],accept:(m,local)=>m.row.kind!=="then"||!sequenceOwnedByDuration(m.first,local.nearby[0],local.nearby[1],local.nearby[2])}));
export const connectivePort=boundedPort<{kind:Kind},ControlMarker>("program.original-connective",{kind:oneOf("and","or","then")});
/** Original connective dictionary, not a command to join. The same selected
 * operator is available to temporal, product, and clinical coordination.
 * Punctuation and negative list linkers are not aliases for positive AND. */
export const connectiveGrammar:GrammarFamily={
 lexicalPorts:[original],phraseRules:[
  deriveUnary({id:"connective.bare",input:original,out:connectivePort,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"connective.punctuated",left:punctuationPort,right:original,out:connectivePort,
   leftRequires:[isOneOf(slot(punctuationPort,"kind"),"semicolon","comma")],assign:{kind:fromRight("kind")},
   selectedInputs:"right",realize:(_f,_p,c)=>c.value})
 ]
};
