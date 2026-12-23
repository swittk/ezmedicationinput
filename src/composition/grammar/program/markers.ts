import {boundedPort,lexicalVocabulary,tokenText,oneOf} from "../../bounded";
import {originalFact,sourceOccurrence} from "../../original-source";
import type {ControlMarker} from "../../domain";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {CONJUNCTIVE_COORDINATION_SURFACES,DISJUNCTIVE_COORDINATION_SURFACES,ACTION_SEQUENCE_MARKERS,
 REGIMEN_SEQUENCE_CONNECTOR_PHRASES,sequenceConnectorEnd} from "../../../hpsg/lexical-classes";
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
export const connectivePort=boundedPort<{kind:Kind},ControlMarker>("program.original-connective",{kind:oneOf("and","or","then")},{lexical:vocab});
/** Original connective dictionary, not a command to join. The same selected
 * operator is available to temporal, product, and clinical coordination.
 * Punctuation and negative list linkers are not aliases for positive AND. */
export const connectiveGrammar:GrammarFamily={
 lexicalPorts:[connectivePort],phraseRules:[],lexicalReceipts(ctx){
  const out=[];
  for(let i=0;i<ctx.limit;i++)for(const m of vocab.at(ctx.tokens,i)){
   const kind=m.row.kind;
   if(m.end>ctx.limit||kind==="then"&&sequenceConnectorEnd(ctx.tokens,i)!==m.end)continue;
   const source=sourceOccurrence(ctx,"program-connective",i,m.end);
   out.push(originalFact(ctx,connectivePort,i,m.end,{kind},source,{kind,sourceRange:source.range,key:[kind,source.first,source.last]},0,m));
  }
  return out;
 }};
