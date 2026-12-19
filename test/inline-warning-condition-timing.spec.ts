import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type CanonicalInstructionGraph,
  type FhirDosage, formatSig, importCanonicalCourse, nextDueDoses, toDosageDetails, parseSig
} from "../src";
import { parseClauseSign } from "../src/parser";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function wireViews(row: FhirDosage) {
  return [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))];
}

describe("Timing on a persistent warning condition", () => {
  const preview = (input: ReturnType<typeof wireViews>[number]) =>
    formatSig(input, "long", { locale: "en", realizationMode: "normalized" });

  function expectDriveWarning(en: string, aspect: "persists" | "worsens" = "persists", th?: string) {
    const graph: CanonicalInstructionGraph = {
      sourceText: "Do not drive if dizziness", sourceLocale: "en",
      actions: [{
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        span: { start: 0, end: 12 }, sourceText: "Do not drive",
        args: [{ role: AdviceArgumentRole.Condition, text: "dizziness", i18n: th ? { en, th } : { en }, relation: AdviceRelation.If }]
      }],
      relations: [{
        kind: AdviceRelation.If, toActionIndex: 0, text: "If dizziness",
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness", aspect },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM", relation: AdviceRelation.After }
      }]
    };
    for (const input of wireViews({ extension: [buildInstructionGraphExtension(graph)!] })) {
      expect(preview(input)).toBe("Do not drive if dizziness " + aspect + " after breakfast.");
      if (th) {
        const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(label).toContain("ยังเวียนศีรษะ");
        expect(label.match(/ยัง/gu)).toHaveLength(1);
        expect(label.match(/หลังอาหารเช้า/gu)).toHaveLength(1);
      }
    }
  }

  it("states persistence once before the selected breakfast timing of a Drive warning", () => {
    for (const en of ["dizziness", "dizziness persists", "dizziness persists after breakfast"])
      expectDriveWarning(en);
  });

  it("inserts a missing aspect before a retained inline Time", () => {
    expectDriveWarning("dizziness after breakfast");
  });

  it("places deterioration before the supplied Time exactly once", () => {
    expectDriveWarning("dizziness after breakfast", "worsens");
    expectDriveWarning("dizziness worsens after breakfast", "worsens");
  });

  it("uses the Thai persistence marker ahead of the finding only once", () => {
    expectDriveWarning("dizziness", "persists", "เวียนศีรษะหลังอาหารเช้า");
    expectDriveWarning("dizziness", "persists", "ยังเวียนศีรษะหลังอาหารเช้า");
  });
});

it.each(["and", "or"])("keeps each procedural Clock and only the first offset across %s", connector => {
  const source = "Gargle 5 mL for 30 seconds twice daily 15 minutes before 8 am " + connector + " before 8 pm";
  const clocks = parseClauseSign(source)!.synsem.valence.temporal!.clocks!;
  expect(clocks.map(clock => source.slice(clock.sourceRange.start, clock.sourceRange.end)))
    .toEqual(["15 minutes before 8 am", "before 8 pm"]);
  const expected = [["08:00:00", "before", { value: 15, unit: "min" }], ["20:00:00", "before", undefined]];
  expect(clocks.map(({ arguments: args }) => [args![0].normalized, args![0].relation, args![0].quantity]))
    .toEqual(expected);
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    // Neither limit is an instruction to give a dose at that instant.
    expect(() => nextDueDoses(input, {
      from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
      frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
    })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const times = row.syntax!.instructionGraph!.actions[0].args.filter(a => a.role === "time");
    if (connector === "and") {
      expect(times.map(arg => [arg.normalized, arg.relation, arg.quantity])).toEqual(expected);
      expect(times[0].text).toBe("15 minutes before 8 am");
    } else {
      expect(times).toHaveLength(1);
      expect(times[0].clockAlternatives?.map(arg => [arg.time, arg.relation, arg.quantity])).toEqual(expected);
    }
  }
});

it.each([
  ["Take 5 mL twice daily 20 minutes after 8 pm", "20:00:00", "after", 20],
  ["15 minutes before 8 am take 5 mL", "08:00:00", "before", 15],
  ["กิน 5 มล. วันละ 2 ครั้ง 15 นาทีก่อน 08:00", "08:00:00", "before", 15]
] as const)("retains the complete displaced Clock on an ordinary administration: %s", (source, normalized, relation, value) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args.filter(a => a.role === "time")).toMatchObject([{ normalized, relation, quantity: { value, unit: "min" } }]);
    expect(args.some(a => a.role === "duration")).toBe(false);
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
  }
});

it("keeps an explicitly governed elapsed duration distinct from the following Clock", () => {
  const parsed = parseSig("Gargle 5 mL for 15 minutes before 8 am");
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args.filter(a => a.role === "duration")).toMatchObject([{ relation: "for", quantity: { value: 15, unit: "min" } }]);
    const clocks = args.filter(a => a.role === "time");
    expect(clocks).toMatchObject([{ normalized: "08:00:00", relation: "before" }]);
    expect(clocks[0].quantity).toBeUndefined();
  }
});
