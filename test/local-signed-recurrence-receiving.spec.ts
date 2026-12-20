import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
const provider = {
  instructionActionMap: { crimp: { code: "clinic-crimp", display: "Crimp", semanticClass: "manipulate" as const,
    procedural: true, argumentParserConfig: { directObjectRole: "object" as const } } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [structuredClone(result.meta.canonical.course!), structuredClone(result.fhir),
    structuredClone(result.fhirNext), structuredClone(toFhirR5Dosages(result.fhir, result.course))];
}

it.each([
  ["Do not swallow twice daily.", "swallow", "twice daily", ""],
  ["Do not swallow twice daily for 3 days.", "swallow", "twice daily", "for 3 days"],
  ["Do not apply the gel every 12 hours for 3 days.", "apply", "every 12 hours", "for 3 days"],
  ["Do not crimp the patch every 8 hours for 2 days.", "clinic-crimp", "every 8 hours", "for 2 days"],
  ["ห้ามแปะแผ่นใหม่ ทุก 12 ชั่วโมง เป็นเวลา 3 วัน", "apply_patch", "ทุก 12 ชั่วโมง", "เป็นเวลา 3 วัน"]
])("keeps the actual signed cadence and course in %s", (source, lemma, time, duration) => {
  const result = parseSig(source, { locale: source.startsWith("ห้าม") ? "th" : "en", ...provider });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of views(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(rows.every(row => !row.schedule?.recurrence)).toBe(true);
    expect(nextDueDoses(wire, query)).toEqual([]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    const action = actions[0];
    expect(action).toMatchObject({ predicate: { lemma }, polarity: "negate" });
    expect(action.args.filter(a => a.role === "time").map(a => a.text)).toEqual([time]);
    expect(action.args.filter(a => a.role === "duration").map(a => a.text)).toEqual(duration ? [duration] : []);
  }
});

it("keeps a provider-signed bounded course between unrelated scheduled doses", () => {
  const source = "Take 2 mL at 08:00. Do not crimp the patch every 8 hours for 2 days. Take 3 mL at bedtime.";
  const result = parseSig(source, provider);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of views(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity?.value)).toEqual([2, 3]);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.polarity === "negate");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ predicate: { lemma: "clinic-crimp" }, args: [
      { role: "object", text: "the patch" }, { role: "time", text: "every 8 hours" },
      { role: "duration", text: "for 2 days", quantity: { value: 2, unit: "d" } }
    ] });
  }
});

it.each([2, 4, 8])("retains every local bounded warning across %i independent doses", count => {
  const chunks: string[] = [];
  const doses: number[] = [];
  for (let i = 0; i < count; i++) {
    chunks.push("Do not apply the gel every 12 hours for " + (i + 2) + " days. Take " + (i + 1) + " mL daily.");
    doses.push(i + 1);
  }
  const result = parseSig(chunks.join(" "));
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of views(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity?.value)).toEqual(doses);
    const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.polarity === "negate");
    expect(warnings).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      expect(warnings[i].predicate.lemma).toBe("apply");
      expect(warnings[i].args.filter(a => a.role === "time").map(a => a.text)).toEqual(["every 12 hours"]);
      expect(warnings[i].args.filter(a => a.role === "duration").map(a => a.quantity?.value)).toEqual([i + 2]);
      expect(rows[i].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  }
});

it("allows the next independent dose to keep its authored alternative", () => {
  const source = "Do not apply the gel every 12 hours for 3 days. Take 2 mL daily or take 3 mL at bedtime.";
  for (const wire of views(parseSig(source))) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity?.value)).toEqual([2, 3]);
    expect(rows[0].choice?.groupId).toBeDefined();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it("allows the next independent dose to keep its authored guard", () => {
  const source = "Do not apply the gel every 12 hours for 3 days. If dizzy take 2 mL as needed.";
  for (const wire of views(parseSig(source))) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity?.value)).toEqual([2]);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason?.coding?.code).toBe("404640003");
  }
});

it.each([2, 4, 8])("retains every warning across %i independent warning-only sentences", count => {
  const source: string[] = [];
  const bounds: number[] = [];
  for (let i = 0; i < count; i++) {
    bounds.push(i + 2);
    source.push("Do not apply the gel every 12 hours for " + (i + 2) + " days.");
  }
  const result = parseSig(source.join(" "));
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of views(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDoses(wire, query)).toEqual([]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(count);
    expect(actions.map(action => action.args.find(a => a.role === "duration")?.quantity?.value)).toEqual(bounds);
    expect(actions.every(action => action.polarity === "negate" &&
      action.args.some(a => a.role === "time" && a.text === "every 12 hours"))).toBe(true);
  }
});
