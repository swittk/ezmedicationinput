import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

function parseViews(source: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(source, { locale });
  const clause = parsed.meta.canonical.clauses[0];
  const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale });
  const graphs = [clause.instructionGraph!, parseInstructionGraphExtension(parsed.fhir[0].extension)!,
    restored.meta.canonical.clauses[0].instructionGraph!];
  return { clause, graphs, text: parsed.longText };
}

it.each(["and", "or"])("keeps both guarded endpoints under %s", link => {
  const { clause, graphs, text } = parseViews(
    "If irritated, clean skin before rinse with water " + link + " if dizzy, take 2 tablets");
  expect(clause.prn).toMatchObject({ enabled: true, reason: { text: "dizziness" } });
  expect(clause.dose).toMatchObject({ value: 2, unit: "tab" });
  expect(clause.instructionScopes).toHaveLength(1);
  expect(clause.instructionScopes![0].target).toEqual(clause.instructionGraph!.actions[0].span);
  expect(text).toContain("before rinse with water " + link + " take 2 tablets");
  for (const graph of graphs) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["clean", "take"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "before", text: "rinse with water"
    }));
    expect(graph.primaryOwnership).toMatchObject({ administrationActionIndex: 1, dose: { actionIndex: 1 } });
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: link === "or" ? "disjunction" : "conjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
  }
});

it.each(["และ", "หรือ"])("keeps the Thai Activity and one connector %s before the PRN dose", link => {
  const { clause, graphs, text } = parseViews(
    "ถ้าผิวแดง เช็ดหน้า หลังเขย่าขวด " + link + "ถ้าปวด กิน 1 เม็ด ทุก 4 ชั่วโมง", "th");
  expect(clause.prn).toMatchObject({ enabled: true, reason: { text: "ปวด" } });
  expect(clause.schedule).toMatchObject({ period: 4, periodUnit: "h" });
  expect(text.split(link)).toHaveLength(2);
  for (const graph of graphs) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wipe", "take"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "after", text: "เขย่าขวด"
    }));
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(1);
    expect(graph.connectorSpans?.[0].coordination).toBe(link === "หรือ" ? "disjunction" : "conjunction");
  }
});

it("ends the preceding object before the independent connector", () => {
  const { graphs, text } = parseViews("ถ้าผิวแดง เช็ดหน้า หรือถ้าปวด กิน 1 เม็ด ทุก 4 ชั่วโมง", "th");
  expect(text.split("หรือ")).toHaveLength(2);
  for (const graph of graphs) expect(graph.actions[0].args[0].text).toBe("หน้า");
});

it("preserves a measured first endpoint before a separately guarded procedure", () => {
  const { graphs, text } = parseViews("If dizzy, take 2 tablets or if irritated, clean skin before rinse with water");
  expect(text).toContain("dizziness or if irritated");
  for (const graph of graphs) {
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(0);
    expect(graph.connectorSpans?.[0].actionEndpoints).toEqual({ leftActionIndex: 0, rightActionIndex: 1 });
  }
});

it.each(["and", "or"])("closes negation before an independent %s branch", link => {
  const prefix = "If red, do not wash face " + link;
  const { clause, graphs, text } = parseViews(prefix + " if dizzy, take 2 tablets");
  expect(clause.dose?.value).toBe(2);
  expect(text).toContain("face " + link + " take 2 tablets");
  for (const graph of graphs) {
    expect(graph.actions[0].polarity).toBe("negate");
    expect(graph.actions[1].polarity).not.toBe("negate");
  }
  for (const graph of parseViews(prefix + " if red, stop and call a doctor").graphs) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wash", "stop", "call"]);
    expect(graph.actions.map(action => action.polarity === "negate")).toEqual([true, false, false]);
  }
  for (const graph of parseViews(prefix + " if nauseated, do not take the medication").graphs)
    expect(graph.actions.map(action => action.polarity === "negate")).toEqual([true, true]);
});
