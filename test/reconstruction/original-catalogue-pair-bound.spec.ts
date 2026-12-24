import {expect,it} from "vitest";
import {boundedPort,checkBoundedGrammar,compileBoundedGrammar,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,literal,lexConst,lexRead,lexicalVocabulary,oneOf,slot,tokenRunSuffix,tokenText} from "../../src/composition/bounded";
import {is,isOneOf} from "../../src/composition/kernel";

import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {originalReceipts} from "../../src/composition/registered-source";

type Source={permit:string;operation:string};const fields={permit:oneOf("yes","no"),operation:oneOf("a","b","c")};
function witness(kind:"exclusive"|"same-row"|"independent"|"open-token"|"cycle"|"overwritten"|"long-head"){
 const records=[{word:"alpha",permit:"yes",operation:"a"},{word:"alpha",permit:"no",operation:"b"}];
 if(kind==="same-row")records.push({word:"alpha",permit:"yes",operation:"b"});
 if(kind==="long-head")records.push({word:Array(49).fill("gamma").join(" "),permit:"yes",operation:"b"});
 const table=lexicalVocabulary(records,r=>r.word.split(" "),tokenText<{lower:string}>("lower"));
 const word=boundedPort<Source,string>("w.original",fields,declaredLexical(table,
  {permit:lexRead(kind==="open-token"?"first":"row","permit"),operation:lexRead("row","operation")},lexRead("row","word")));
 const trail=tokenRunSuffix<{lower:string}>(["tail"],["lower"]),tail=boundedPort<{},string>("w.tail",{},declaredLexical(trail,{},lexConst("tail")));
 const holder=boundedPort<Source,string>("w.holder",fields),form=boundedPort<{permit:string},string>("w.form",{permit:fields.permit}),
  accepted=boundedPort<{},string>("w.accepted",{});
 const base=deriveUnary({id:"base",input:word,out:holder,assign:{operation:fromLeft("operation"),permit:fromLeft("permit")},selectedInputs:"left",realize:(_f,h)=>h.value});
 const normal=deriveUnary({id:"ordinary",input:word,out:form,assign:{permit:fromLeft("permit")},selectedInputs:"left",realize:(_f,h)=>h.value});
 const wide=deriveBinary({id:"append",left:holder,right:tail,out:form,leftRequires:[isOneOf(slot(holder,"operation"),"b","c")],
  assign:{permit:fromLeft("permit")},selectedInputs:"left",realize:(_f,l)=>l.value});
 const consume=deriveUnary({id:"consume",input:form,out:accepted,requires:[is(slot(form,"permit"),"yes")],assign:{},selectedInputs:"left",realize:(_f,l)=>l.value});
 const r: Parameters<typeof checkBoundedGrammar>[0]["phraseRules"][number][]=[base,normal,wide,consume];
 if(kind==="independent")r.push(deriveBinary({id:"independent",left:word,right:word,out:holder,assign:{permit:fromLeft("permit"),operation:fromRight("operation")},selectedInputs:"left",realize:(_f,l)=>l.value}));
 if(kind==="cycle")r.push(deriveBinary({id:"carry",left:holder,right:word,out:holder,atStart:true,assign:{permit:fromLeft("permit"),operation:fromLeft("operation")},selectedInputs:"left",realize:(_f,l)=>l.value}));
 if(kind==="overwritten")r.push(deriveUnary({id:"derived-value",input:word,out:holder,assign:{permit:fromLeft("permit"),operation:literal("b")},selectedInputs:"left",realize:(_f,h)=>h.value}));
 const g={lexicalPorts:[word,tail],phraseRules:r},c=checkBoundedGrammar(g);return {g,accepted,width:c.global.find(p=>p.port===accepted.id)?.finiteSourceWidth};
}
it("traces a shared finite-row exclusion, including through an original recursive carry",()=>{
 for(const k of ["exclusive","cycle"] as const)expect(witness(k).width).toBe("1");
});
it("keeps same-spelling genuine peers, separately licensed daughter values, and open token fields",()=>{
 for(const k of ["same-row","independent","open-token","overwritten"] as const)expect(witness(k).width).toBeUndefined();
});
it("retains the complete long original reading when the registered tuple actually occurs",()=>{
 const {g,accepted,width}=witness("long-head");expect(width).toBeUndefined();
 const s=Array(49).fill("gamma").concat(Array(65).fill("tail")).join(" ");
 const tokens=tokenize(s,{}),ctx={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};
 const run=compileBoundedGrammar(g,{requireLexicalWork:true}).parse(tokens.length,originalReceipts(g.lexicalPorts,ctx),undefined,tokens,ctx);
 expect(run.at(accepted,0,tokens.length)).toHaveLength(1);
});
