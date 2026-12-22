import { expect, it } from "vitest";
import { calculateTotalUnits, getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src/index";
import type { ParseOptions } from "../src/types";

const prior = "Infuse 80 mL over 2 hours starting 2026-11-22 at 08:00";
const later = "40 mL over 1 day weekly at 09:00";
const date = "from 2026-11-23";
const utc = "2026-11-22T00:00:00Z";
const query = { orderedAt: utc, from: utc, timeZone: "UTC", limit: 4, durationValue: 22, durationUnit: "d" as const };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

it.each([date + " " + later, later + " " + date])(
  "keeps each infusion's own volume, runtime and clock across the selected dated transition: %s", tail => {
    for (const w of views(prior + ", then " + tail)) {
      const [first, second] = importCanonicalCourse(w).stages.map(stage => stage.administrations[0]);
      expect(first.schedule?.recurrence).toMatchObject({ occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      expect(second.schedule?.recurrence).toMatchObject({ occurrenceDuration: 1, occurrenceDurationUnit: "d" });
      expect(second.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDosesDetailed(w, query).map(visit => [visit.time.slice(0, 16), visit.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2026-11-22T08:00", 80], ["2026-11-23T09:00", 40],
          ["2026-11-30T09:00", 40], ["2026-12-07T09:00", 40]]);
      expect(calculateTotalUnits({ dosage: w, ...query }).totalUnits).toBe(200);
    }
  });

it("does not add a second 08:00 infusion when the original first phase is conditional", () => {
  for (const w of views("If dizzy, " + prior + ", then " + date + " " + later)) {
    const due = nextDueDosesDetailed(w, { ...query, evaluateCondition: () => false });
    expect(due.some(d => d.time.startsWith("2026-11-23T08:00"))).toBe(false);
  }
});

it("a false condition on the second infusion cannot grant the following weekly dose", () => {
  for (const w of views(prior + ", then if dizzy, " + date + " " + later)) {
    const due = nextDueDosesDetailed(w, { ...query, evaluateCondition: () => false });
    expect(due.some(d => d.time.startsWith("2026-11-30T09:00"))).toBe(false);
  }
});

it("honors a registered administering Method's runtime license on its own dated phase", () => {
  const source = prior.replace("Infuse", "Pump") + ", then " + date + " " + later;
  for (const over of [false, true]) {
    const options: ParseOptions = { instructionActionMap: { pump: { ...getMedicationInstructionAction("infuse")!,
      code: "pump", display: "Pump", aliases: ["pump"], i18n: {}, administrationDurationIntroducers: over ? ["over"] : ["in"] } } };
    for (const w of views(source, options)) {
      const selected = importCanonicalCourse(w).stages.flatMap(s => s.administrations)
        .some(a => a.amounts?.[0]?.quantity?.value === 40 && a.schedule?.recurrence?.occurrenceDuration === 1);
      expect(selected).toBe(over);
    }
  }
});

const loading = prior.replace("2 hours", "1 hour");
const maintenance = "infuse 40 mL over 20 minutes";
it("keeps the explicitly headed second infusion after recording the completed loading dose", () => {
  for (const w of views(loading + ", then " + maintenance)) {
    const before = nextDueDosesDetailed(w, query);
    expect(before.map(d => [d.time.slice(0, 16), d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2026-11-22T08:00", 80], ["2026-11-22T09:00", 40]]);
    const supplied = { ...query, from: "2026-11-22T08:45:00Z", priorCount: 1,
      priorDoseTimes: ["2026-11-22T08:00:00Z"] };
    expect(nextDueDosesDetailed(w, supplied).map(d => d.time)).toEqual(["2026-11-22T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: w, ...supplied }).totalUnits).toBe(40);
  }
});

it("does not let a completed loading dose grant a separately prohibited infusion", () => {
  for (const w of views(loading + ", then do not " + maintenance)) {
    expect(nextDueDosesDetailed(w, query).map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([80]);
    expect(calculateTotalUnits({ dosage: w, ...query }).totalUnits).toBe(80);
  }
});
