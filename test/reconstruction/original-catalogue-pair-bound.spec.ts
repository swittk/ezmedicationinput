import {expect,it} from "vitest";
import {boundedPort,checkBoundedGrammar,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexConst,lexRead,lexicalVocabulary,oneOf,slot,tokenRunSuffix,tokenText} from "../../src/composition/bounded";
import {is,isOneOf} from "../../src/composition/kernel";

type Source={permit:string;operation:string};const fields={permit:oneOf("yes","no"),operation:oneOf("a","b","c")};
function witness(kind:"exclusive"|"same-row"|"independent"|"open-token"|"cycle"){
 const records=[{word:"alpha",permit:"yes",operation:"a"},{word:"alpha",permit:"no",operation:"b"}];
 if(kind==="same-row")records.push({word:"alpha",permit:"yes",operation:"b"});
 const table=lexicalVocabulary(records,r=>[r.word],tokenText<{lower:string}>("lower"));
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
 const c=checkBoundedGrammar({lexicalPorts:[word,tail],phraseRules:r});return c.global.find(p=>p.port===accepted.id)?.finiteSourceWidth;
}
it("traces a shared finite-row exclusion, including through an original recursive carry",()=>{
 for(const k of ["exclusive","cycle"] as const)expect(witness(k)).toBe("1");
});
it("keeps same-spelling genuine peers, separately licensed daughter values, and open token fields",()=>{
 for(const k of ["same-row","independent","open-token"] as const)expect(witness(k)).toBeUndefined();
});
