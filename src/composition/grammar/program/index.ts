import { lexeme, unary, binary, port } from "../../kernel";
import { memberPort, markerPort, programPort, keyParts, type ControlMarker, type CompositionProgram } from "../../domain";
import type { HpsgClauseContext } from "../../../hpsg/rule-context";
import { coordinationConnectorKind, sequenceConnectorEnd, HARD_SEGMENT_BOUNDARY_TOKENS, normalizeTokenLower } from "../../../hpsg/lexical-classes";
export const programLexicalPorts = [markerPort];
export function markerLexicalReceipts(context: HpsgClauseContext) {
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
const boundary = port<{ program: CompositionProgram; marker: ControlMarker }>("clinical.independent-left",
  value => [...keyParts(value.program.key), "boundary", ...keyParts(value.marker.key)]);
export const programRules = [
  unary({ id: "program.member", input: memberPort, out: programPort,
    apply: ({value}) => ({ key: value.key, members: [value], links: [] }) }),
  binary({ id: "program.independent-marker", left: programPort, right: markerPort, out: boundary, atStart: true,
    apply: (p, m) => m.value.kind === "boundary" ? { program: p.value, marker: m.value } : undefined }),
  binary({ id: "program.independent-member", left: boundary, right: memberPort, out: programPort, atStart: true,
    apply: ({value: {program, marker}}, {value: member}) => ({ key: [...keyParts(program.key), "independent",
      ...keyParts(marker.key), ...keyParts(member.key)], members: [...program.members, member],
      links: [...program.links, { kind: "independent" as const, implicit: true,
        from: program.members.length - 1, to: program.members.length, sourceRange: marker.sourceRange }] }) }),
  binary({ id: "program.terminal-delimiter", left: programPort, right: markerPort, out: programPort, atEnd: true,
    apply: (p, marker) => marker.value.terminal ? p.value : undefined })
];
