import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const due = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const crimp = {
  instructionActionMap: { crimp: { code: "crimp", display: "Crimp", semanticClass: "manipulate" as const,
    procedural: true, acceptsAmount: true, definesDose: true, argumentParserConfig: { directObjectRole: "object" as const } } }
};

function representations(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Do not crush or chew 1 tablet every morning. Do not crush or chew 2 tablets every morning.", ["chew", "chew"]],
  ["Do not crush or chew 1 tablet every morning. Do not crush or swallow 2 tablets every morning", ["chew", "swallow"]],
  ["ห้ามบด หรือเคี้ยว 1 เม็ด ทุกเช้า. ห้ามบด หรือกลืน 2 เม็ด ทุกเช้า.", ["chew", "swallow"]],
  ["Do not crush or crimp 1 tablet. Do not crush or crimp 2 tablets.", ["crimp", "crimp"]]
] as const)("keeps each independently signed sentence closed in %s", (source, peers) => {
  const result = parseSig(source, peers[0] === "crimp" ? crimp : undefined);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of representations(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDoses(wire, due)).toEqual([]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
      ["crush", "negate"], [peers[0], "negate"], ["crush", "negate"], [peers[1], "negate"]
    ]);
    expect(actions.filter(a => a.predicate.lemma !== "crush").flatMap(a => a.args.filter(arg => arg.role === "amount").map(arg => arg.quantity)))
      .toMatchObject([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
  }
});

it.each([2, 4, 8])("keeps all %i independent doses and distinct prohibitions", count => {
  const chunks: string[] = [];
  for (let i = 0; i < count; i++)
    chunks.push("Do not crush or chew " + (i + 1) + (i ? " tablets every morning. Take " : " tablet every morning. Take ") + (i + 2) + " mL daily.");
  const result = parseSig(chunks.join(" "));
  expect(result.meta.leftoverText).toBeFalsy();
  const expected: { value: number; unit: string }[] = [];
  for (let i = 0; i < count; i++) expected.push({ value: i + 2, unit: "mL" });
  for (const wire of representations(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(r => r.amounts ?? []).map(amount => amount.quantity)).toMatchObject(expected);
    const peers = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "chew");
    expect(peers).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      expect(peers[i].polarity).toBe("negate");
      expect(peers[i].args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: i + 1, unit: "tab" });
      const time = peers[i].args.find(arg => arg.role === "time");
      expect(time?.coding?.code ?? time?.normalized).toBe("MORN");
    }
  }
});

it.each([
  ["Do not crush or chew 1 tablet every morning. If dizzy take 2 mL as needed.", [2]],
  ["Do not crush or chew 1 tablet every morning. Take 2 mL daily or take 3 mL at bedtime.", [2, 3]]
] as const)("does not collapse a live guard or alternative into the preceding sentence: %s", (source, amounts) => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of representations(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity.value)).toEqual(amounts);
    if (amounts.length === 1) {
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].syntax?.prn?.reason?.coding?.code).toBe("404640003");
    } else {
      expect(rows[0].choice?.groupId).toBeDefined();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    }
  }
});
