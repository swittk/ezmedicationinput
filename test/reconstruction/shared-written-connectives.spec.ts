import {it,expect} from "vitest";
import {connectiveGrammar,connectivePort,punctuatedSuccessor} from "../../src/composition/grammar/program/markers";
import {punctuationRules,punctuationSources,independentDelimiter} from "../../src/composition/grammar/program/terminal";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
const grammar={lexicalPorts:[...connectiveGrammar.lexicalPorts,...punctuationSources],phraseRules:[...connectiveGrammar.phraseRules,...punctuationRules]};
const engine=compileBoundedGrammar(grammar,{requireLexicalWork:true}),roots=[connectivePort,independentDelimiter,punctuatedSuccessor];
it.each([
 [",","and","and",false,false],[";","and","and",true,false],[".","and",undefined,true,false],
 [",","or","or",false,false],[";","or","or",false,false],[".","or",undefined,false,false],
 [",","then","then",false,true],[";","then","then",false,true],[".","then","then",false,true],
 [";","afterwards","then",false,false],[",","และ","and",false,false],[";","แล้ว","then",false,true]
]as const)("joins the physical %s + %s only once while retaining each licensed receiver",(p,w,kind,independent,successor)=>{
 const source=p+" "+w,tokens=tokenize(source,{}),ctx={state:new ParserState(source,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const chart=engine.parse(tokens.length,originalReceipts(grammar.lexicalPorts,ctx),roots,tokens,ctx);
 const pos=tokens.findIndex(t=>t.original===p),last=tokens.findIndex(t=>t.original===w)+1;
 const marker=chart.at(connectivePort,pos,last)[0]?.value,bound=chart.at(independentDelimiter,pos,last)[0]?.value,lead=chart.at(punctuatedSuccessor,pos,last)[0]?.value;
 expect(marker?.kind).toBe(kind);expect(Boolean(bound)).toBe(independent);expect(Boolean(lead)).toBe(successor);
 if(lead)expect(source.slice(lead.sourceRange.start,lead.sourceRange.end)).toBe(p+" "+w);
 if(bound)expect(source.slice(bound.sourceStart,bound.sourceEnd)).toBe(p+" "+w);
 if(marker)expect(source.slice(marker.sourceRange.start,marker.sourceRange.end)).toBe(p==="."?w:p+" "+w);
 expect(chart.metrics.binaryAttempts).toBeLessThanOrEqual(1);
});
