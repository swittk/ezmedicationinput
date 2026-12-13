import { expect, it } from "vitest";
import {
  getAdviceLocaleAdapter, registerAdviceLocaleAdapter,
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter,
  hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each(["a new patch", "a fresh patch", "an unused patch"])("selects one qualified application of %s", noun => {
  const original = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({ ...original,
      hasContrastiveNominal: text => /\bunused\b/i.test(text) || Boolean(original.hasContrastiveNominal?.(text)) });
    for (const input of views("Apply " + noun + " daily")) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      const m = members[0];
      expect(m.syntax?.method?.text).toBe("Apply");
      expect(m.route?.coding?.[0].code).toBe("45890007");
      expect(m.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(m.amounts ?? []).toEqual([]);
      const object = m.syntax?.instructionGraph?.actions[0].args[0];
      expect(object).toMatchObject({ role: AdviceArgumentRole.Object, text: noun });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply " + noun + " transdermally once daily.");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const unknown = noun === "an unused patch";
      expect(thai).toContain(unknown ? "Apply " + noun : "แผ่นใหม่");
      expect(hasUntranslatedText(input, "th")).toBe(unknown);
      expect(object?.conceptId).toBe(unknown ? undefined : "new_patch");
      expect(JSON.stringify(input)).toBe(before);
    }
  } finally { registerInstructionActionLocaleAdapter(original); }
});

it("keeps a replacement schedule off an immediate tablet", () => {
  for (const input of views("Take 1 tablet now, apply a new patch daily")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(members[1].schedule?.recurrence?.frequency).toBe(1);
    expect(members[1].route?.coding?.[0].code).toBe("45890007");
    expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each(["daily", "at night", "every 12 hours for 3 days", "daily. Remove the old patch first."])(
  "leaves an unknown follow-up application open with a local time of %s", time => {
    for (const input of views("Take 1 tablet now, apply Zorbix " + time)) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.unresolvedFollowUpDose).toBe(true);
      const args = m.syntax?.instructionGraph?.actions[0].args;
      expect(args?.[0]).toMatchObject({ role: AdviceArgumentRole.Object, text: "Zorbix" });
      expect(args?.[1].role).toBe(AdviceArgumentRole.Time);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each(["Remove the old patch first.", "Then remove the old patch."])("keeps authored precedence in %s", tail => {
  for (const input of views("Apply a new patch daily. " + tail)) {
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toBe("Apply a new patch transdermally once daily. " + tail);
  }
});

it.each(["a new patch", "a fresh patch", "a new gel"])("keeps the indication with %s", noun => {
  for (const input of views("Take 1 tablet now, apply " + noun + " daily if needed")) {
    const m = importCanonicalCourse(input).stages[0].administrations;
    expect(m).toHaveLength(2);
    expect(m[0].asNeeded).not.toBe(true);
    expect(m[1].asNeeded).toBe(true);
    expect(m[1].schedule?.recurrence?.frequency).toBe(1);
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("immediately; Apply " + noun);
    expect(text).toContain("once daily as needed");
  }
});

it.each([false, true])("uses the selected reference provider for meal advice (registered %s)", registered => {
  const original = getAdviceLocaleAdapter("en");
  try {
    if (registered) registerAdviceLocaleAdapter({ ...original, medicationConditions: {
      ...original.medicationConditions!,
      medicationTargetReferences: new Map([["that medicine", { en: "that medicine", th: "ยานั้น" }]])
    } });
    for (const input of views("Take 1 tablet now, take that medicine with food")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.unresolvedFollowUpDose).toBe(registered ? undefined : true);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      if (registered) expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  } finally { registerAdviceLocaleAdapter(original); }
});

it.each(["may apply Zorbix at night", "may take Zorbix with food", "take Zorbix at the usual time"])(
  "retains the uncosted product in %s", followUp => {
    for (const input of views("Take 1 tablet now, " + followUp)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it("keeps a removal qualifier on its object when the patch has a separate application site", () => {
  const source = "Apply one patch every 24 hours to clean dry hairless skin; remove old patch first.";
  for (const input of views(source)) {
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("Remove old patch first.");
    expect(label.match(/\bfirst\b/gi)).toHaveLength(1);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
  }
});

it("retains separate first aid advice after the patch removal instruction", () => {
  const source = "Apply one patch every 24 hours to clean dry hairless skin; remove old patch first. First aid only.";
  for (const input of views(source)) {
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("Remove old patch first. First aid only.");
  }
});
