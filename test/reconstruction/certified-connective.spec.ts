import {originalReceipts} from "../../src/composition/registered-source";
import {expect,it} from "vitest";
import {punctuationRules,punctuationSources} from "../../src/composition/grammar/program/terminal";
import {install} from "../../src/composition/registry";
import {connectiveGrammar,connectivePort} from "../../src/composition/grammar/program/markers";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const grammar=install([connectiveGrammar,{lexicalPorts:punctuationSources,phraseRules:punctuationRules}],[connectivePort]);
function run(s:string){const tokens=tokenize(s,{}),c={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]},f=originalReceipts(connectiveGrammar.lexicalPorts,c);
 return {tokens,f,selected:grammar(c).best(connectivePort)?.value};}
it.each([["and","and"],["or","or"],["then","then"],["หรือ","or"],["และ","and"],["แล้ว","then"],["after that","then"],["followed by","then"],["next week","then"]])("selects original %s, not a second grammar spelling",(text,kind)=>{
 const {selected}=run(text);expect(selected?.kind).toBe(kind);expect(selected?.sourceRange).toEqual({start:0,end:text.length});
});
it.each(["nor",",",";","before","not"])("does not manufacture a positive connector from %s",s=>expect(run(s).selected).toBeUndefined());
it("a duration-selected next week cannot mark a second phase",()=>{
 expect(run("for the next week").f).toHaveLength(0);
});

it.each([["; then","then",2],[", and","and",2],["; or","or",2]] as const)("an authentic overt operator, not punctuation, provides its meaning and source: %s",(s,kind,start)=>{expect(run(s).selected).toMatchObject({kind,sourceRange:{start,end:s.length}});});
it.each([", , and",", then or",". and"])("does not widen punctuation or chain repeated markers: %s",s=>expect(run(s).selected).toBeUndefined());
