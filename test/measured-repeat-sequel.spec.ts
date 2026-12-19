import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 4 };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
const lead = "Take 1 tablet now, ";
const provider = lead + "retake 2 tablets ";
const repeat = lead + "repeat 2 tablets ";

it.each([
  provider + "every 8 hours then stop",
  provider + "every 8 hours; then stop if dizzy",
  provider + "max 3 doses per day, every 8 hours then stop",
  provider + "every 8 hours, max 3 doses per day; then stop if dizzy",
  repeat + "every 8 hours then stop",
  repeat + "every 8 hours; then stop if dizzy",
  repeat + "max 3 doses per day, every 8 hours then stop if dizzy",
  "Take 1 tablet now then repeat 2 tablets every 8 hours then stop",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 8 ชั่วโมง แล้วหยุด",
  "กิน 1 เม็ดทันที, retake 2 เม็ด ไม่เกิน 3 ครั้งต่อวัน, ทุก 8 ชั่วโมง แล้วหยุด",
  provider + "every 6 hours and do not drive",
  provider + "every 6 hours then do not repeat"
])("keeps the repeat interval and the following directive separate in %s", source => {
  const configured = source.includes("retake");
  const p = parseSig(source, configured ? { instructionActionMap: { retake } } : undefined);
  const warning = source.includes("do not");
  for (const view of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext)]) {
    const stages = importCanonicalCourse(view).stages;
    expect(stages.map(stage => stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const first = stages[0].administrations[0], later = stages[1].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    expect(first.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(later.schedule?.recurrence).toMatchObject({ period: warning ? 6 : 8, periodUnit: "h" });
    if (source.includes("max") || source.includes("ไม่เกิน"))
      expect(later.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: "d" });
    const graph = later.syntax!.instructionGraph!, index = configured ? 1 : 0;
    expect(graph.actions).toHaveLength(index + 1);
    if (configured) expect(graph.actions[0].predicate.lemma).toBe("retry");
    const sequel = graph.actions[index];
    if (warning) {
      expect(sequel.polarity).toBe("negate");
      expect(sequel.predicate.lemma).toBe(source.endsWith("drive") ? "drive" : "repeat");
    } else expect(sequel.predicate.lemma).toBe("stop");
    if (source.includes("dizzy")) {
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: index }));
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).match(/if dizzy/gi)).toHaveLength(1);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }).match(/เวียนศีรษะ/g)).toHaveLength(1);
    }
    const due = nextDueDosesDetailed(view, query);
    expect(due.map(hit => hit.time.slice(8, 16))).toEqual(warning
      ? ["01T00:00", "01T06:00", "01T12:00", "01T18:00"]
      : ["01T00:00", "01T08:00", "01T16:00", "02T00:00"]);
    expect(due.every(hit => !hit.asNeeded)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: view }).totalUnits).toBe(warning ? 31 : 23);
  }
});

it("keeps a registered safety sequel's condition off the measured recurrence", () => {
  const source = "Take 1 tablet now, then repeat for 3 doses every 6 hours then sit down if dizzy";
  const action = { code: "clinic-seat", display: "Sit down", semanticClass: "procedure", procedural: false };
  for (const declared of [false, true]) {
    const parsed = parseSig(source, { instructionActionMap: { "sit down": declared
      ? { ...action, safetyScopeTarget: true } : action } });
    if (declared) expect(parsed.meta.leftoverText).toBeUndefined();
    for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const view = JSON.parse(JSON.stringify(value));
      const stages = importCanonicalCourse(view).stages;
      expect(stages.map(stage => stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [1]]);
      const later = stages[1].administrations[0], graph = later.syntax?.instructionGraph;
      expect(later.schedule?.recurrence).toMatchObject({ count: 3, period: 6, periodUnit: "h" });
      if (declared) {
        expect(graph?.actions.map(member => member.predicate.lemma)).toEqual(["clinic-seat"]);
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      } else expect(graph?.relations?.some(relation => relation.kind === "if") ?? false).toBe(false);
      const due = nextDueDosesDetailed(view, query);
      expect(due).toHaveLength(4);
      expect(due.every(hit => !hit.asNeeded)).toBe(true);
    }
  }
});
