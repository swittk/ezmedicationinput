import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
const inputs = (p: ReturnType<typeof parseSig>) =>
  [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value)));

it.each([
  ["en", "Take 1 tablet PRN nausea or seek medical attention if dizzy.", "consult", "404640003", "or"],
  ["th", "กิน 1 เม็ด PRN คลื่นไส้ หรือโทรหาแพทย์ถ้ามีผื่น", "call", "271807003", "หรือ"]
] as const)("keeps separately guarded no-dose advice outside the measured PRN in %s", (locale, source, followUp, condition, connector) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of inputs(p)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [medicine] = rows;
    expect(medicine.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(medicine.asNeeded).toBe(true);
    expect(medicine.syntax?.prn?.reason?.coding?.code).toBe("422587007");
    expect(medicine.predicate).toBeUndefined();
    expect(medicine.choice).toBeUndefined();
    const graph = medicine.syntax?.instructionGraph;
    expect(graph?.actions.map(frame => frame.predicate.lemma)).toEqual([followUp]);
    expect(graph?.actions.map(frame => frame.polarity)).toEqual([undefined]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { coding: { code: condition } } }]);
    expect(graph?.connectorSpans).toMatchObject([{ text: connector, coordination: "disjunction" }]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("leaves a separately measured alternative as medication, not advice", () => {
  const p = parseSig("Take 1 tablet PRN nausea or take 2 tablets if symptoms persist", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of inputs(p)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.every(row => row.asNeeded === true)).toBe(true);
    expect(rows[0].choice?.groupId).toBeDefined();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const row of rows) {
      const choice = row.choice!;
      expect(nextDueDoses(input, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } })).toEqual([]);
    }
  }
});
