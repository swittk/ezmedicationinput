import {lexicalFact} from "./bounded";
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
  const source=Object.freeze({first,last,range,input,text:input.slice(range.start,range.end),provider});
  occurrences.set(source,{context,start,end});
  return source;
}
export function originalFact<I,R>(context:CompositionSourceContext,port:Port<I,R>,start:number,end:number,facet:I,source:object,value:R,score=0,vocabularyMatch?:object,preference?:string):Lexeme<I>{
  const origin=occurrences.get(source);
  if(!(origin?.context===context&&origin.start===start&&origin.end===end)&&
      !(end===start+1&&start>=0&&end<=context.limit&&context.tokens[start]===source))
    throw TypeError("Lexical reading does not occupy its original token extent: "+port.id);
  const basis=lexicalFact(port,start,end,Object.freeze(facet),source,value,score);
  const f=vocabularyMatch||preference!==undefined?{...basis,vocabularyMatch,preference}:basis;
  Object.freeze(f.selectedResult);Object.freeze(f);issued.set(f,context);return f;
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
