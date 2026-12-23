import {boundedPort,deriveBinary,deriveUnary,endingSource,oneOf,slot,fromLeft,literal,mappedLexical} from "../../bounded";
import {is,sourceRegion} from "../../kernel";
import {firstPairSource,firstPair} from "./enclosures";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {ControlMarker,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {hardBoundaryPort,positiveMeasuredTerm,completeCourse} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
import {originalMatch} from "../../original-source";
import {materialize,type Local} from "./realization";
import {tokenBoundaryAtOrAfter} from "../../../lexer/lex";
import {resolveCourseLanguage} from "../../../localization-registry";
import {inferMedicationLocale} from "../../../locale-detection";

const prefixes=new WeakMap<Context,string>();
const headingSource=endingSource<Token,string,Context>((tokens,end,c)=>{
 let prefix=prefixes.get(c);if(prefix===undefined){prefix=resolveCourseLanguage(c.options?.locale??inferMedicationLocale(c.state.input),c.options?.i18n).choicePrefix.trim().toLowerCase();prefixes.set(c,prefix);}
 if(!prefix)return;const e=tokens[end-1].sourceEnd,start=e-prefix.length;if(start<0||c.state.input.slice(start,e).toLowerCase()!==prefix)return;
 const i=tokenBoundaryAtOrAfter(tokens,"sourceStart",start);if(i<end&&tokens[i].sourceStart===start)return {row:prefix,start:i};
});
const heading=boundedPort<{},string>("coordinate.original-choice-heading",{},mappedLexical(headingSource,m=>({facet:{},value:m.row}),{source:"match"}));
type Enclosure=NonNullable<Token["closingParenthesis"]>;
// The lexer's actual pair is an original source fact even when its opener
// was moved by locale expansion. Multiple pairs may start on the same term.
const pairSource=endingSource<Token,Enclosure,Context>((tokens,end,c)=>{
 const pair=tokens[end-1].closingParenthesis;if(!pair||pair.end!==tokens[end-1].sourceEnd)return;
 const start=tokenBoundaryAtOrAfter(tokens,"sourceStart",pair.start);if(start<end&&tokens[start].sourceStart===pair.start)return {row:pair,start};
});
const pair=boundedPort<{},Enclosure>("coordinate.original-enclosure",{},mappedLexical(pairSource,m=>({facet:{},value:m.row}),{source:"match"}));
const bit=oneOf(true,false);type Requirements={readonly needsChoice:boolean};
const region=sourceRegion(hardBoundaryPort,firstPair,pair),scope={fromRegion:region.through},ongoing={fromRegion:region.prefix};
const operand=boundedPort<{},Local>("coordinate.positive-operand",{});
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",{needsChoice:bit});
const marked=boundedPort<Requirements,{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{needsChoice:bit});
const joined=boundedPort<Requirements,Local>("coordinate.positive-group",{needsChoice:bit});
const transport=(f:Requirements,x:{value:Local})=>x.value;
const base=(p:CompositionProgram):Local=>({expr:p});
const punctuation=(t:Token):ControlMarker=>({kind:"boundary",sourceRange:{start:t.sourceStart,end:t.sourceEnd},key:[t]});
export const certifiedCoordinationGrammar:GrammarFamily={
 lexicalPorts:[heading,pair,firstPair],
 phraseRules:[
  deriveUnary({id:"coordinate.measured-operand",input:positiveMeasuredTerm,out:operand,assign:{},selectedInputs:"left",realize:(_f,m)=>base(m.value)}),
  deriveUnary({id:"coordinate.closed-operand",input:joined,out:operand,fromRegion:region.exact,requires:[is(slot(joined,"needsChoice"),false)],assign:{},selectedInputs:"left",realize:(_f,g)=>({expr:{sealed:g.value.expr}})}),
  deriveUnary({id:"coordinate.start",input:operand,out:opened,...scope,assign:{needsChoice:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:operand,out:opened,...scope,assign:{needsChoice:literal(true)},selectedInputs:"right",realize:(_f,_h,p)=>p.value}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"left",realize:transport}),
  deriveBinary({id:"coordinate.and",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"and")],
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.or",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"or")],
   assign:{needsChoice:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.measured-list",left:opened,right:punctuationPort,out:marked,...ongoing,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.enclosed-separator",left:opened,right:hardBoundaryPort,out:marked,fromRegion:region.enclosedPrefix,
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.measured-recipient",left:marked,right:operand,out:joined,...scope,
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({expr:{left:l.value.local.expr,marker:l.value.operator,right:r.value.expr}})}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:completeCourse,...scope,requires:[is(slot(joined,"needsChoice"),false)],assign:{},selectedInputs:"left",realize:(_f,g)=>materialize(g.value)})
 ]};
