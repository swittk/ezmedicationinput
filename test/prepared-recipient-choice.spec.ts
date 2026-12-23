import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

it("requires a choice between two timed treatment sites sharing a prepared amount", () => {
  const parsed = parseSig("Pour 3 mL into a cup; apply to the wound at 08:00 on Monday or to the rash at 19:00 on Friday.");
  const from = "2027-01-04T00:00:00Z";
  const week = { orderedAt: from, from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const expected = [
    ["wound", "2027-01-04T08:00:00+00:00"],
    ["rash", "2027-01-08T19:00:00+00:00"]
  ];
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(dosage, { ...week, limit: 1 })).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(unresolved);
    for (const [i, row] of rows.entries()) {
      const graph = row.syntax!.instructionGraph!;
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
      expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("a cup");
      expect(graph.actions[1].args.find(a => a.role === "site")?.text).toContain(expected[i][0]);
      const choice = row.choice!;
      const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDosesDetailed(dosage, { ...options, limit: 1 });
      expect(due.map(x => [x.administration.target?.text, x.time])).toEqual([expected[i]]);
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({
        totalUnits: 3, unit: "mL", quantityKind: "scheduled"
      });
    }
  }
});

it("keeps a trailing weekday with its own application when it also carries an exclusion", () => {
  const parsed = parseSig("Pour 2 mL into a cup and apply to the wound at 09:00 on Monday or to the rash at 18:00 on Friday except Sunday.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  expect(rows.map(row => {
    const choice = row.choice!;
    return calculateTotalUnits({ ...week, dosage,
      alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits;
  })).toEqual([2, 2]);
});

it("binds the two treatment sites when a provisional site also spans the second application", () => {
  const parsed = parseSig("Pour 2 mL into your palm and rub onto your scalp in the morning or onto the rash in the evening.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows.map(row => {
    const [pour, rub] = row.syntax!.instructionGraph!.actions;
    return [pour.args.find(a => a.role === "destination")?.text, rub.args.find(a => a.role === "site")?.text];
  })).toEqual([["your palm", "your scalp"], ["your palm", "the rash"]]);
  const from = "2027-01-04T00:00:00Z";
  expect(rows.map(row => {
    const choice = row.choice!;
    const options = {
      from, orderedAt: from, timeZone: "UTC", limit: 1, eventClock: { MORN: "07:15", EVE: "18:20" },
      alternativeChoices: { [choice.groupId]: choice.branchId }
    };
    const [due] = nextDueDosesDetailed(dosage, options);
    return [due.administration.target?.text, due.time];
  })).toEqual([["scalp", "2027-01-04T07:15:00+00:00"], ["rash", "2027-01-04T18:20:00+00:00"]]);
});

it.each([
  ["in the morning or in the evening", "the morning", "the evening", "07:15", "18:20"],
  ["at 09:00 or at 18:00", "09:00", "18:00", "09:00", "18:00"]
])("keeps a measured application on each alternative time at one site, %s", (when, first, second, am, pm) => {
  const parsed = parseSig(`Pour 2 mL into your palm and rub onto your scalp ${when}.`);
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows).toHaveLength(2);
  const from = "2027-01-04T00:00:00Z";
  const week = { orderedAt: from, from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15", EVE: "18:20" } };
  expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(
    expect.objectContaining({ code: "alternative-choice-required" }));
  expect(rows.map(row => {
    const { groupId, branchId } = row.choice!;
    const selected = { ...week, alternativeChoices: { [groupId]: branchId } };
    const [due] = nextDueDosesDetailed(dosage, { ...selected, limit: 1 });
    const time = row.syntax!.instructionGraph!.actions[1].args.find(arg => arg.role === "time");
    const total = calculateTotalUnits({ ...selected, dosage });
    return [time?.text, due.administration.target?.text, due.time, total.totalUnits, total.unit];
  })).toEqual([[first, "scalp", `2027-01-04T${am}:00+00:00`, 14, "mL"],
    [second, "scalp", `2027-01-04T${pm}:00+00:00`, 14, "mL"]]);
});

it("keeps the preparation within the alternative that uses it", () => {
  const parsed = parseSig("Pour 3 mL into a cup; apply to the wound at 08:00 or apply 2 mL to the rash at 19:00.");
  const dosage = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows).toHaveLength(2);
  const from = "2027-01-04T00:00:00Z";
  expect(rows.map(row => {
    const { groupId, branchId } = row.choice!;
    const selected = { from, orderedAt: from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
    const [due] = nextDueDosesDetailed(dosage, { ...selected, limit: 1 });
    const total = calculateTotalUnits({ ...selected, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day });
    return [row.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "pour") ?? false, due.administration.target?.text,
      due.time, total.totalUnits, total.unit];
  })).toEqual([
    [true, "wound", "2027-01-04T08:00:00+00:00", 21, "mL"],
    [false, "rash", "2027-01-04T19:00:00+00:00", 14, "mL"]
  ]);
});

it("executes the last timed Site in a shared application choice", () => {
  const parsed = parseSig("Pour 3 mL into a cup and apply to the wound at 08:00 or to the rash at 12:00 or to the scalp at 19:00.");
  const dosage = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows.map(row => row.target?.text)).toEqual(["wound", "rash", "scalp"]);
  const { groupId, branchId } = rows[2].choice!;
  const from = "2027-01-04T00:00:00Z";
  const selected = { from, orderedAt: from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
  const [due] = nextDueDosesDetailed(dosage, { ...selected, limit: 1 });
  expect([due.time, due.administration.target?.text]).toEqual(["2027-01-04T19:00:00+00:00", "scalp"]);
  expect(calculateTotalUnits({ ...selected, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
    .toMatchObject({ totalUnits: 21, unit: "mL" });
});

it("executes both sites in a conjunctive branch of one measured choice", () => {
  const parsed = parseSig("Pour 3 mL into a cup and apply to the wound at 08:00 or to the rash at 12:00 and to the scalp at 19:00.");
  const dosage = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows.map(row => row.target?.text)).toEqual(["wound", "rash", "scalp"]);
  const from = "2027-01-04T00:00:00Z";
  expect(rows.slice(0, 2).map(row => {
    const { groupId, branchId } = row.choice!;
    const selected = { from, orderedAt: from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
    const due = nextDueDosesDetailed(dosage, { ...selected, limit: 2 });
    const total = calculateTotalUnits({ ...selected, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day });
    return [due.map(d => [d.administration.target?.text, d.time]), total.totalUnits, total.unit];
  })).toEqual([
    [[["wound", "2027-01-04T08:00:00+00:00"], ["wound", "2027-01-05T08:00:00+00:00"]], 21, "mL"],
    [[["rash", "2027-01-04T12:00:00+00:00"], ["scalp", "2027-01-04T19:00:00+00:00"]], 42, "mL"]
  ]);
});

it("uses the Friday clock in place of the time borrowed from Monday", () => {
  const parsed = parseSig("Apply 3 mL to the wound at 08:00 on Monday or on Friday at 19:00.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhir));
  const friday = importCanonicalCourse(dosage).stages[0].administrations[1];
  const { groupId, branchId } = friday.choice!;
  const from = "2027-01-04T00:00:00Z";
  const selected = { orderedAt: from, from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
  expect(nextDueDosesDetailed(dosage, { ...selected, limit: 2 }).map(d => d.time)).toEqual([
    "2027-01-08T19:00:00+00:00", "2027-01-15T19:00:00+00:00"
  ]);
});

it("keeps the elided Friday treatment with Wednesday inside a single choice", () => {
  const parsed = parseSig("Apply 3 mL to the wound at 08:00 on Monday or to the rash at 12:00 on Wednesday and at 19:00 on Friday.");
  const dosage = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const from = "2027-01-04T00:00:00Z";
  expect(rows.slice(0, 2).map(row => {
    const { groupId, branchId } = row.choice!;
    const selected = { orderedAt: from, from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
    const due = nextDueDosesDetailed(dosage, { ...selected, limit: 2 });
    const total = calculateTotalUnits({ ...selected, dosage, durationValue: 28, durationUnit: FhirPeriodUnit.Day });
    return [due.map(d => [d.administration.target?.text, d.time]), total.totalUnits, total.unit];
  })).toEqual([
    [[["wound", "2027-01-04T08:00:00+00:00"], ["wound", "2027-01-11T08:00:00+00:00"]], 12, "mL"],
    [[["rash", "2027-01-06T12:00:00+00:00"], ["rash", "2027-01-08T19:00:00+00:00"]], 24, "mL"]
  ]);
});

it("keeps a later explicit dose outside both timed alternatives of the earlier dose", () => {
  const parsed = parseSig("Apply 3 mL to the wound at 08:00 on Monday or to the rash at 12:00 on Wednesday " +
    "and apply 2 mL to the scalp at 19:00 on Friday.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const from = "2027-01-04T00:00:00Z";
  expect(rows[2].choice).toBeUndefined();
  expect(rows.slice(0, 2).map(row => {
    const { groupId, branchId } = row.choice!;
    const selected = { orderedAt: from, from, timeZone: "UTC", alternativeChoices: { [groupId]: branchId } };
    return nextDueDosesDetailed(dosage, { ...selected, limit: 2 }).map(({ administration, time }) =>
      [administration.target?.text, administration.amounts?.[0].quantity?.value, time]);
  })).toEqual([
    [["wound", 3, "2027-01-04T08:00:00+00:00"], ["scalp", 2, "2027-01-08T19:00:00+00:00"]],
    [["rash", 3, "2027-01-06T12:00:00+00:00"], ["scalp", 2, "2027-01-08T19:00:00+00:00"]]
  ]);
});

it.each([
  ["Dissolve 1 tablet in water and drink at 08:00 or at 12:00 or at 20:00 for 3 days.",
    ["08:00", "12:00", "20:00"], 1, 3],
  ["Pour 2 mL into the palm and rub onto the scalp at 09:00 or at 18:00 or at 22:00.",
    ["09:00", "18:00", "22:00"], 2, 7]
] as const)("binds one preparation and one local Clock per alternative in %s", (source, times, dose, days) => {
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 10 };
  const parsed = parseSig(source);
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(times.length);
    expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(times.length);
    expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], { groupId, branchId } = row.choice!;
      const selected = { ...week, alternativeChoices: { [groupId]: branchId } };
      const actions = row.syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(2);
      expect(actions[1].args.filter(a => a.role === "time").map(a => a.text)).toEqual([times[i]]);
      expect(row.amounts?.[0].quantity?.value).toBe(dose);
      const due = nextDueDosesDetailed(dosage, selected).filter(event => event.time < "2027-01-11");
      expect(due.map(event => event.time.slice(11, 16))).toEqual(Array(days).fill(times[i]));
      expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(days * dose);
    }
  }
});

it("retains each prepared recipient's own amount and calendar through either normalized label", () => {
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 8 };
  for (const [source, expected] of [
    ["Pour 3 mL into a cup; apply to the wound at 08:00 or to the rash at 19:00 on Friday.",
      [["wound", 3, 7, "2027-01-04T08:00"], ["rash", 3, 1, "2027-01-08T19:00"]]],
    ["Pour 3 mL into a cup, then apply to the wound at 08:00 or apply 2 mL to the rash at 19:00.",
      [["wound", 3, 7, "2027-01-04T08:00"], ["rash", 2, 7, "2027-01-04T19:00"]]]
  ] as const) {
    const original = parseSig(source);
    const views = (p: ReturnType<typeof parseSig>) =>
      [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
    const labels = new Set<string>([source]);
    for (const value of views(original)) for (const locale of ["en", "th"] as const)
      labels.add(formatSig(value, "long", { locale, realizationMode: "normalized" }));
    for (const label of labels) {
      const result = parseSig(label);
      expect(result.meta.leftoverText).toBeFalsy();
      for (const value of views(result)) {
        const dosage = JSON.parse(JSON.stringify(value));
        expect(() => calculateTotalUnits({ ...week, dosage })).toThrowError(
          expect.objectContaining({ code: "alternative-choice-required" }));
        const choices = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        for (const [site, amount, visits, first] of expected) {
          const choice = choices.find(row => row.target?.text === site)?.choice;
          expect(choice).toBeDefined();
          const selected = { ...week, alternativeChoices: { [choice!.groupId]: choice!.branchId } };
          const due = nextDueDosesDetailed(dosage, selected).filter(x => x.time < "2027-01-11");
          expect(due).toHaveLength(visits);
          expect(due[0].time.slice(0, 16)).toBe(first);
          for (const visit of due) {
            expect(visit.administration.target?.text).toBe(site);
            expect(visit.administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
          }
          expect(calculateTotalUnits({ ...selected, dosage })).toMatchObject({ totalUnits: visits * amount, unit: "mL" });
        }
      }
    }
  }
});
