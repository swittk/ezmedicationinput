import { appendGroup } from "./sequence";
import { lexeme, unary, binary, factoredPort } from "../../kernel";
import { memberPort, markerPort, programPort, closedProgramPort, type ProgramFrontier, type ControlMarker, type CompositionProgram } from "../../domain";
import type { CompositionSourceContext } from "../../source-context";
import { coordinationConnectorKind, sequenceConnectorEnd, HARD_SEGMENT_BOUNDARY_TOKENS, normalizeTokenLower } from "../../../hpsg/lexical-classes";
export const programLexicalPorts = [markerPort];
export function markerLexicalReceipts(context: CompositionSourceContext) {
  const result = [];
  const tokens = context.tokens;
  for (let i = 0; i < context.limit; i++) {
    const first = tokens[i];
    const word = normalizeTokenLower(first), order = sequenceConnectorEnd(tokens, i);
    const coordination = coordinationConnectorKind(word);
    const terminal = first.original === "." || first.original === "!" || first.original === "?";
    const kind: ControlMarker["kind"] | undefined = order !== undefined ? "then" :
      coordination === "conjunction" ? "and" : coordination === "disjunction" ? "or" :
      terminal || HARD_SEGMENT_BOUNDARY_TOKENS.has(word) || first.original === "," || first.original === "，" || first.original === ";" ? "boundary" : undefined;
    if (!kind) continue;
    const end = order ?? i + 1, last = tokens[end - 1];
    const sourceRange = { start: first.sourceStart, end: last.sourceEnd };
    const value: ControlMarker = { kind, sourceRange, key: [kind, first, last],
      ...(kind === "boundary" && terminal ? { terminal: true as const } : {}),
      ...(first.original === "," || first.original === "，" ? { listDelimiter: true as const } : {}) };
    result.push(lexeme(markerPort, i, end, value, first));
  }
  return result;
}
// This port is private to independent append. No successor inspects the closed
// left meaning, its size or an alternative owner: only the original boundary
// is external to the optimal prefix. Keep the winning prefix as its proof.
const boundary = factoredPort<ControlMarker,{program:CompositionProgram;marker:ControlMarker}>(
  "clinical.independent-left", value => value.key);
// A local term may be one selected member or a sealed registered group,
// never another independently appended prefix. Its original frontier is
// also what a following dependent operation is licensed to observe.
const term=factoredPort<ProgramFrontier,CompositionProgram>("clinical.independent-term",{last:true,carry:true});
export const programRules = [
  // A punctuation delimiter may introduce an independently authored overt
  // connective. The latter alone contributes its semantic scope and endpoints.
  binary({id:"program.punctuated-connective",left:markerPort,right:markerPort,out:markerPort,
    apply:({value:a},{value:b})=>a.kind==="boundary" && !a.terminal && b.kind!=="boundary" &&
      b.sourceRange.start>a.sourceRange.start ? {...b,key:[a,b]} : undefined}),
  unary({id:"program.member",input:memberPort,out:term,
    apply:m=>({last:m.value,carry:null}),realize:(_f,m)=>({key:m.value.key,members:[m.value],links:[]})}),
  unary({id:"program.closed-group",input:closedProgramPort,out:term,
    apply:()=>({last:null,carry:null}),realize:(_f,p)=>p.value}),
  unary({id:"program.local-term",input:term,out:programPort,apply:t=>t.value,realize:(_f,t)=>t.value}),
  binary({id:"program.independent-marker",left:programPort,right:markerPort,out:boundary,atStart:true,
    apply:(_p,m)=> m.value.kind==="boundary"?m.value:undefined,
    realize:(_facet,p,m)=>({program:p.value,marker:m.value})}),
  binary({id:"program.independent-term",left:boundary,right:term,out:programPort,atStart:true,
    apply:(_b,t)=>t.value,
    realize:(_facet,{value:{program,marker}},t)=>appendGroup(program,t.value,{kind:"independent",implicit:true,sourceRange:marker.sourceRange},marker.key)}),
  binary({id:"program.terminal-delimiter",left:programPort,right:markerPort,out:programPort,atEnd:true,
    apply:(p,m)=>m.value.terminal?p.value:undefined,realize:(_facet,p)=>p.value})
];
