import {lexicalFact,readMatched,type VocabularyMatch} from "./bounded";
import {readAdmittedMatch} from "./lexical-reading";
import type {Lexeme,Port} from "./kernel";
import type {CompositionSourceContext} from "./source-context";

/** The verifiable input boundary. The registered provider interprets its
 * original tokens; the chart can verify identity/extent, not clinical meaning. */
const occurrences=new WeakMap<object,{context:CompositionSourceContext;start:number;end:number}>();
const issued=new WeakMap<object,CompositionSourceContext>();
export function sourceOccurrence(context:CompositionSourceContext,provider:string,start:number,end:number){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>=end||end>context.limit)
    throw RangeError("Invalid original token extent");
  const first=context.tokens[start],last=context.tokens[end-1],input=context.state.input;
  const range=Object.freeze({start:first.sourceStart,end:last.sourceEnd});
  let text:string|undefined;
  const source=Object.freeze({first,last,range,input,sourceLocale:context.options?.locale,get text(){return text??(text=input.slice(range.start,range.end));},provider});
  occurrences.set(source,{context,start,end});
  return source;
}
function checkSource(context:CompositionSourceContext,portId:string,start:number,end:number,source:object){
  const origin=occurrences.get(source);
  if(!(origin?.context===context&&origin.start===start&&origin.end===end)&&
      !(end===start+1&&start>=0&&end<=context.limit&&context.tokens[start]===source))
    throw TypeError("Lexical reading does not occupy its original token extent: "+portId);
}
export function originalFact<I,R>(context:CompositionSourceContext,port:Port<I,R>,start:number,end:number,facet:I,source:object,value:R,score=0,vocabularyMatch?:object,preference?:string):Lexeme<I>{
  checkSource(context,port.id,start,end,source);
  const basis=lexicalFact(port,start,end,Object.freeze(facet),source,value,score);
  const f=vocabularyMatch||preference!==undefined?{...basis,vocabularyMatch,preference}:basis;
  Object.freeze(f.selectedResult);Object.freeze(f);issued.set(f,context);return f;
}
/** The installed row mapping is the sole constructor of facet, hidden value,
 * score and preference. Retain its exact frozen tuple, never pair it with a
 * caller-supplied result or a different same-spelling interpretation. */
export function originalMatch<I,R>(context:CompositionSourceContext,port:Port<I,R>,
    match:VocabularyMatch<unknown,unknown>,source?:object):Lexeme<I>{
  // The match itself already identifies its issuing table, original vector
  // and physical extent. A separate interpreted source still needs checking.
  if(source!==undefined && source!==match)checkSource(context,port.id,match.start,match.end,source);
  const fact=readMatched(port,match,context,source??match);
  issued.set(fact,context);
  return fact;
}
/** Original candidates may be genuinely homographic; evaluate their own
 * lexical restriction without admitting any facts from a family callback. */
export function issueAdmittedMatch<I,R>(context:CompositionSourceContext,port:Port<I,R>,
 match:VocabularyMatch<unknown,unknown>,source:object):Lexeme<I>|undefined{
 if(source!==match)checkSource(context,port.id,match.start,match.end,source);
 const fact=readAdmittedMatch(port,match,context,source);if(fact)issued.set(fact,context);return fact;
}
/** A typed provider reading supplies its OWN source; callers do not pass
 * its value separately from the nominal/head's original source receipt. */
export function originalReading<I,R extends {readonly source:object}>(context:CompositionSourceContext,port:Port<I,R>,
  start:number,end:number,facet:I,reading:R,score=0,vocabularyMatch?:object,preference?:string):Lexeme<I>{
  return originalFact(context,port,start,end,facet,reading.source,reading,score,vocabularyMatch,preference);
}
/** No trusting a copied span or a transplanted selected result. Only the
 * intact record returned by this provider invocation can cross the boundary. */
export const issuedIn=(fact:Lexeme<any>,context:CompositionSourceContext)=>issued.get(fact)===context;
