import {expect,it} from "vitest";
import {boundedPort,deriveBinary,lexicalFact,oneOf,slot} from "../../src/composition/bounded";
import {compileGrammar,is} from "../../src/composition/kernel";
const flag=oneOf(false,true);
it("ranks an accepted whole original on its receiving edge, never its mere lexical presence",()=>{
 const head=boundedPort<{mayTakeObject:boolean},string>("test.selecting-head",{mayTakeObject:flag},{lexical:"unit"});
 const noun=boundedPort<{whole:boolean},string>("test.original-argument",{whole:flag},{lexical:"unit"});
 const result=boundedPort<{},string>("test.closed",{}),select=deriveBinary({
  id:"test.selected-object",left:head,right:noun,out:result,leftRequires:[is(slot(head,"mayTakeObject"),true)],
  declaredArgument:{side:"right",slot:"whole"},assign:{},selectedInputs:"both",realize:()=>"caller-object"
 }),measure=deriveBinary({id:"test.default-measure",left:head,right:noun,out:result,weight:1_000_000,
  assign:{},selectedInputs:"both",realize:()=>"authored-measure"});
 for(const phraseRules of [[select,measure],[measure,select]]){
  const g=compileGrammar({lexicalPorts:[head,noun],phraseRules});
  for(const mayTakeObject of [true,false])for(const whole of [true,false]){
   const chart=g.parse(2,[lexicalFact(head,0,1,{mayTakeObject},{},"head"),lexicalFact(noun,1,2,{whole},{},"noun")]);
   expect(chart.best(result)?.value).toBe(mayTakeObject&&whole?"caller-object":"authored-measure");
   expect(chart.at(noun,1,2)[0].declaredCoverage).toBe(0);
   expect(chart.best(result)?.declaredCoverage).toBe(mayTakeObject&&whole?1:0);
  }
 }
 expect(()=>deriveBinary({id:"bad.unselected-declaration",left:head,right:noun,out:result,assign:{},selectedInputs:"left",
  declaredArgument:{side:"right",slot:"whole"},realize:()=>"bad"})).toThrow(/selected boolean source slot/);
});
