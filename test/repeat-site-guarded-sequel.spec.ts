import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const start = "2027-01-01T00:00:00Z", initial = "Instill 1 drop in the right eye now, then ";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const right = "1290032005", left = "1290031003";
const siteFirst = "in the left eye every 6 hours", timeFirst = "every 6 hours in the left eye";
function views(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([
  [siteFirst, "Do not drive."], [timeFirst, "Do not drive."],
  [siteFirst, "Call if dizzy."], [timeFirst, "Call if dizzy."]
])("closes the local interval on repeat %s before %s", (head, warning) => {
  for (const dosage of views(initial + "repeat " + head + ". " + warning)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0], second = stages[1].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    expect(second.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(second.amounts?.[0].quantity?.value).toBe(1);
    const events = nextDueDosesDetailed(dosage, query);
    expect(events.map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", right], ["06:00", left], ["12:00", left]]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(8);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/giu)).toHaveLength(1);
    expect(en).not.toMatch(/\brepeat\b/iu);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    if (warning.startsWith("Call")) {
      expect(en.match(/call if dizzy/giu)).toHaveLength(1);
      expect(th).toMatch(/โทร.*ถ้า.*เวียนศีรษะ/u);
    } else {
      expect(en.match(/do not drive/giu)).toHaveLength(1);
      expect(th).toMatch(/ห้าม.*ขับรถ/u);
    }
  }
});

it.each(["if needed", "as needed", "PRN"])("keeps %s between the recipient and interval local", guard => {
  for (const dosage of views(initial + "repeat in the left eye " + guard + " every 6 hours")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.period).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    const args = graph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ role: "site", coding: { code: left } });
    expect(args?.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    if (guard === "if needed") expect(graph?.relations?.find(r => r.kind === "if"))
      .toMatchObject({ toActionIndex: 0, condition: { conceptId: "needed" } });
    expect(nextDueDosesDetailed(dosage, query).map(e => e.time.slice(11, 16))).toEqual(["00:00"]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([false, true])("retains the registered Repeat graph with definesDose %s", definesDose => {
  const options: ParseOptions = { instructionActionMap: { reinstill: { code: "reapply", display: "Reinstill",
    semanticClass: "repeat", procedural: true, realizer: "relation-duration", acceptsAmount: true, definesDose } } };
  for (const dosage of views(initial + "reinstill " + siteFirst + ". Call if dizzy.", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(definesDose ? 2 : 1);
    expect(stages[0].administrations[0].schedule?.recurrence?.period).toBeUndefined();
    const graph = stages[stages.length - 1].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["reapply", "call"]);
    expect(nextDueDosesDetailed(dosage, query).map(e => e.time.slice(11, 16)))
      .toEqual(definesDose ? ["00:00", "06:00", "12:00"] : ["00:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(definesDose ? 8 : 1);
  }
});

it("keeps a separate guarded call after the selected interval", () => {
  const source = initial + "repeat " + siteFirst + ", then call the clinic if dizzy.";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const follow = stages[1].administrations[0];
    expect(follow.asNeeded).toBeFalsy();
    expect(follow.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    const graph = follow.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["call"]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0 });
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(8);
    const english = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(english.match(/call the clinic if dizzy/giu)).toHaveLength(1);
  }
});
