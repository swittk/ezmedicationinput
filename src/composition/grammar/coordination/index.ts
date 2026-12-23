import { binary, factoredPort, field, is, unary, observe } from "../../kernel";
import { markerPort, programPort, type ControlMarker } from "../../domain";
import { boundary, term, type IndependentLeft } from "../program/term";
import { appendGroup } from "../program/sequence";
import { paired,preserveScope,type Enclosure } from "../program/delimiters";
import { header } from "./lexicon";
import { materialize,type Local } from "./realization";
export { coordinationPorts,coordinationReceipts } from "./lexicon";
interface Marked {readonly local:Local;readonly marker:ControlMarker}
const positive=is(field(term,"selected-administrations",t=>t.measured),true);
const exclusive=is(field(term,"single-choice",t=>t.exclusive),true);
const beginning=factoredPort<true,{prefix?:IndependentLeft}>("coordination.headed-domain",String);
const open=factoredPort<boolean,Local>("coordination.open-domain",String); // true: actual choice heading still applies
const marked=factoredPort<{marker:ControlMarker;header:boolean},Marked>("coordination.marked-domain",{marker:true,header:true});
const joined=factoredPort<{header:boolean;exclusive:boolean},Local>("coordination.joined-domain",{header:true,exclusive:true});
interface GroupFacet {fence:Enclosure;exclusive:boolean}
const paren=factoredPort<GroupFacet,Local>("coordination.parenthesized-domain",{fence:true,exclusive:true});
const parenJoined=factoredPort<GroupFacet,Local>("coordination.parenthesized-join",{fence:true,exclusive:true});
const parenMarked=factoredPort<{fence:Enclosure;marker:ControlMarker},Marked>("coordination.parenthesized-coordinator",{fence:true,marker:true});
export const positiveCoordination=[
  unary({id:"coordinate.open-at-root",input:term,out:open,atStart:true,requires:[positive],
    apply:()=>false,realize:(_f,t)=>({expr:t.value})}),
  binary({id:"coordinate.open-after-boundary",left:boundary,right:term,out:open,atStart:true,rightRequires:[positive],
    apply:()=>false,realize:(_f,b,t)=>({prefix:b.value,expr:t.value})}),
  unary({id:"coordinate.heading-at-root",input:header,out:beginning,atStart:true,
    apply:()=>true as const,realize:()=>({})}),
  binary({id:"coordinate.heading-after-boundary",left:boundary,right:header,out:beginning,atStart:true,
    apply:()=>true as const,realize:(_f,b)=>({prefix:b.value})}),
  binary({id:"coordinate.headed-operand",left:beginning,right:term,out:open,rightRequires:[positive],
    apply:()=>true,realize:(_f,h,t)=>({prefix:h.value.prefix,expr:t.value})}),
  binary({id:"coordinate.heading-on-closed-choice",left:beginning,right:term,out:programPort,rightRequires:[positive,exclusive],
    apply:()=>({last:null,carry:null}),realize:(_f,h,t)=>{
      const b=h.value.prefix;return b?appendGroup(b.program,t.value,{kind:"independent",implicit:true,sourceRange:b.marker.sourceRange},b.marker.key):t.value;}}),
  unary({id:"coordinate.continue-domain",input:joined,out:open,apply:j=>j.value.header,realize:(_f,j)=>j.value}),
  binary({id:"coordinate.conjunction",left:open,right:markerPort,out:marked,scopes:preserveScope,
    apply:(o,m)=>m.value.kind==="and"||m.value.kind==="or"||m.value.kind==="boundary"&&m.value.listDelimiter?{marker:m.value,header:o.value}:undefined,
    realize:(f,l)=>({local:l.value,marker:f.marker})}),
  binary({id:"coordinate.bind-conjunct",left:marked,right:term,out:joined,scopes:preserveScope,rightRequires:[positive],
    apply:m=>({header:m.value.header,exclusive:m.value.marker.kind==="or"}),
    realize:(_f,m,t)=>({prefix:m.value.local.prefix,expr:{left:m.value.local.expr,marker:m.value.marker,right:t.value}})}),
  unary({id:"coordinate.complete-domain",input:joined,out:programPort,
    apply:j=>!j.value.header||j.value.exclusive?{last:null,carry:null}:undefined,realize:(_f,j)=>materialize(j.value)}),
  // Delimited constituents are scoped by the actual original pair. Scope is
  // established before realization; the later projection never guesses at it.
  observe({id:"coordinate.parenthesized-operand",input:term,evidence:paired,at:"start",out:paren,requires:[positive],
    apply:(t,e)=>({fence:e.value,exclusive:t.value.exclusive}),realize:(_f,t)=>({expr:t.value})}),
  binary({id:"coordinate.parenthesized-conjunction",left:paren,right:markerPort,out:parenMarked,scopes:preserveScope,
    apply:(p,m)=>m.value.sourceRange.end<=p.value.fence.end&&(m.value.kind==="or"||m.value.kind==="and"||m.value.kind==="boundary"&&!m.value.terminal)
      ?{fence:p.value.fence,marker:m.value}:undefined,realize:(f,l)=>({local:l.value,marker:f.marker})}),
  binary({id:"coordinate.parenthesized-conjunct",left:parenMarked,right:term,out:parenJoined,rightRequires:[positive],scopes:preserveScope,
    apply:(m)=>({fence:m.value.fence,exclusive:m.value.marker.kind==="or"}),
    realize:(_f,m,t)=>({expr:{left:m.value.local.expr,marker:m.value.marker,right:t.value}})}),
  unary({id:"coordinate.continue-parenthesized",input:parenJoined,out:paren,apply:p=>p.value,realize:(_f,p)=>p.value}),
  observe({id:"coordinate.close-parentheses",input:parenJoined,evidence:paired,at:"exact",out:term,
    apply:(p,e)=>p.value.fence===e.value?{last:null,measured:true,exclusive:p.value.exclusive}:undefined,realize:(_f,p)=>materialize(p.value)})
];
