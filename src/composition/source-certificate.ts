import type {Grammar} from "./kernel";
import {shapes} from "./shape";
import {isVocabulary} from "./vocabulary";
import {hasLexicalMapping} from "./lexical-reading";

/** Inspect actual engine-issued recognizers, not claims from a family. Bounds
 * on output incidence are distinct from time spent inside a recognizer. */
export function lexicalSourceCertificate(ports:Grammar["lexicalPorts"]){
  return ports.map(port=>{
    const value=shapes.get(port)?.lexical, source=isVocabulary(value)?value:undefined;
    return {port:port.id,mapped:hasLexicalMapping(port),perStart:source?.perStart??null,
      perEnd:source?.perEnd??null,maxWidth:source?.maxWidth??null};
  });
}
export function assertOriginalLexicalSources(ports:Grammar["lexicalPorts"]){
  const errors:string[]=[];
  for(const s of lexicalSourceCertificate(ports)){
    if(!s.mapped||s.perStart===null&&s.perEnd===null)errors.push(s.port+
      (s.mapped?" (no bounded original endpoint)":" (no authenticated row mapping)"));
  }
  if(errors.length)throw TypeError("Uncertified original lexical sources: "+errors.join(", "));
}
