import {expect,it} from "vitest";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {connectiveGrammar,connectivePort} from "../../src/composition/grammar/program/markers";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const grammar=compileBoundedGrammar(connectiveGrammar);
function run(s:string){const tokens=tokenize(s,{}),c={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]},f=connectiveGrammar.lexicalReceipts(c);
 return {tokens,f,selected:grammar.parse(tokens.length,f,undefined,tokens).best(connectivePort)?.value};}
it.each([["and","and"],["or","or"],["then","then"],["หรือ","or"],["และ","and"],["แล้ว","then"],["after that","then"],["followed by","then"],["next week","then"]])("selects original %s, not a second grammar spelling",(text,kind)=>{
 const {selected}=run(text);expect(selected?.kind).toBe(kind);expect(selected?.sourceRange).toEqual({start:0,end:text.length});
});
it.each(["nor",",",";","before","not"])("does not manufacture a positive connector from %s",s=>expect(run(s).selected).toBeUndefined());
it("a duration-selected next week cannot mark a second phase",()=>{
 expect(run("for the next week").f.some(f=>f.port===connectivePort)).toBe(false);
});
