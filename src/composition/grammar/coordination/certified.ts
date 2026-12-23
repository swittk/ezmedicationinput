import {boundedPort,deriveBinary,deriveUnary,endingSource,functionalSource,oneOf,slot,fromLeft,literal,mappedLexical} from "../../bounded";
import {is} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {ControlMarker,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {hardBoundaryPort,positiveMeasuredTerm,completeCourse} from "../program/completion";
import {connectivePort} from "../program/markers";
import {sourceOccurrence,originalMatch} from "../../original-source";
import {materialize,type Local} from "./realization";
import {tokenBoundaryAtOrAfter} from "../../../lexer/lex";
import {resolveCourseLanguage} from "../../../localization-registry";
import {inferMedicationLocale} from "../../../locale-detection";

const prefixes=new WeakMap<Context,string>();
const headingSource=functionalSource<Token,string,Context>((tokens,i,c)=>{
 let prefix=prefixes.get(c);if(prefix===undefined){prefix=resolveCourseLanguage(c.options?.locale??inferMedicationLocale(c.state.input),c.options?.i18n).choicePrefix.trim().toLowerCase();prefixes.set(c,prefix);}
 if(!prefix)return;const start=tokens[i].sourceStart,end=start+prefix.length;if(c.state.input.slice(start,end).toLowerCase()!==prefix)return;
 const j=tokenBoundaryAtOrAfter(tokens,"sourceEnd",end,i);if(j<c.limit&&tokens[j].sourceEnd===end)return {row:prefix,end:j+1};
});
const heading=boundedPort<{},string>("coordinate.original-choice-heading",{},mappedLexical(headingSource,m=>({facet:{},value:m.row})));
type Enclosure=NonNullable<Token["closingParenthesis"]>;
// The lexer's actual pair is an original source fact even when its opener
// was moved by locale expansion. Multiple pairs may start on the same term.
const pairSource=endingSource<Token,Enclosure,Context>((tokens,end,c)=>{
 const pair=tokens[end-1].closingParenthesis;if(!pair||pair.end!==tokens[end-1].sourceEnd)return;
 const start=tokenBoundaryAtOrAfter(tokens,"sourceStart",pair.start);if(start<end&&tokens[start].sourceStart===pair.start)return {row:pair,start};
});
const pair=boundedPort<{},Enclosure>("coordinate.original-enclosure",{},mappedLexical(pairSource,m=>({facet:{},value:m.row})));
const bit=oneOf(true,false);type Requirements={readonly needsChoice:boolean};
const scope={fromBoundary:hardBoundaryPort,scopes:[pair]};
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",{needsChoice:bit});
const marked=boundedPort<Requirements,{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{needsChoice:bit});
const joined=boundedPort<Requirements,Local>("coordinate.positive-group",{needsChoice:bit});
const transport=(f:Requirements,x:{value:Local})=>x.value;
const base=(p:CompositionProgram):Local=>({expr:p});
export const certifiedCoordinationGrammar:GrammarFamily={
 lexicalPorts:[heading,pair],lexicalReceipts:c=>{const out=[];
  for(let i=0;i<c.limit;i++){
   const h=headingSource.at(c.tokens,i,c);if(h)out.push(originalMatch(c,heading,h,sourceOccurrence(c,"choice-heading",i,h.end)));
   const p=pairSource.at(c.tokens,i+1,c);if(p)out.push(originalMatch(c,pair,p,sourceOccurrence(c,"source-enclosure",p.start,p.end)));
  }return out;
 },
 phraseRules:[
  deriveUnary({id:"coordinate.start",input:positiveMeasuredTerm,out:opened,...scope,assign:{needsChoice:literal(false)},realize:(_f,p)=>base(p.value)}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:positiveMeasuredTerm,out:opened,...scope,assign:{needsChoice:literal(true)},realize:(_f,_h,p)=>base(p.value)}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:fromLeft("needsChoice")},realize:transport}),
  deriveBinary({id:"coordinate.and",left:opened,right:connectivePort,out:marked,...scope,rightRequires:[is(slot(connectivePort,"kind"),"and")],
   assign:{needsChoice:fromLeft("needsChoice")},realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.or",left:opened,right:connectivePort,out:marked,...scope,rightRequires:[is(slot(connectivePort,"kind"),"or")],
   assign:{needsChoice:literal(false)},realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.measured-recipient",left:marked,right:positiveMeasuredTerm,out:joined,...scope,
   assign:{needsChoice:fromLeft("needsChoice")},realize:(_f,l,r)=>({expr:{left:l.value.local.expr,marker:l.value.operator,right:r.value}})}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:completeCourse,...scope,requires:[is(slot(joined,"needsChoice"),false)],assign:{},realize:(_f,g)=>materialize(g.value)})
 ]};
