import { expect, it } from "vitest";
import {
  AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalAdministration
} from "../src/index";

it.each(["the face or hands", "the hands and face"])(
  "retains the target choice %s on the procedure and the dose on the transfer", target => {
    const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
      `wash ${target} after use; use in the morning in the evening. Do not douche the vagina`;
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
        "shake", "pour", "mix", "rub", "clean", "rinse", "wash", "douche"
      ]);
      expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
      const wash = graph.actions[6];
      expect(wash.args).toMatchObject([
        { role: "site", text: target }, { role: "activity", relation: "after", text: "use" }
      ]);
      expect(source.slice(wash.args[0].span!.start, wash.args[0].span!.end)).toBe(target);
      expect(graph.actions[7].polarity).toBe(AdvicePolarity.Negate);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site).toBeUndefined();
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
      expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    }
  }
);

it.each([
  ["and", "conjunction"],
  ["or", "disjunction"]
])("preserves the two headed operands of wash the face %s wash the hands", (word, kind) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
    `wash the face ${word} wash the hands after use; use in the morning in the evening. Do not douche the vagina`;
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      "shake", "pour", "mix", "rub", "clean", "rinse", "wash", "wash", "douche"
    ]);
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(graph.actions[5].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    expect(graph.actions[6].args).toMatchObject([{ role: "site", text: "the face" }]);
    expect(graph.actions[7].args[0]).toMatchObject({ role: "site", text: "the hands" });
    expect(graph.actions[7].args[1]).toMatchObject({ role: "activity", relation: "after" });
    expect(graph.actions[8].polarity).toBe(AdvicePolarity.Negate);
    expect(graph.connectorSpans?.filter(link => link.actionEndpoints)).toMatchObject([
      { coordination: "conjunction", actionEndpoints: { leftActionIndex: 5, rightActionIndex: 6 } },
      { coordination: kind, actionEndpoints: { leftActionIndex: 6, rightActionIndex: 7 } }
    ]);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(row.site).toBeUndefined();
  }
});

it.each([
  ["Pour 2 mL into the palm; ", "", "in the morning.", ["MORN"]],
  ["Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and ",
    " after use", "in the morning in the evening. Do not douche the vagina", ["MORN", "EVE"]]
] as const)("keeps both recipients of the alternative following %s", (before, after, schedule, times) => {
  const source = before + "wash the face or apply to the wound" + after + "; use " + schedule;
  const parsed = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", EVE: "18:00" }, limit: 3 };
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(4);
    const [prep, left, right, support] = members;
    expect(prep.choice).toBeUndefined();
    expect(support.choice).toBeUndefined();
    expect(left.choice?.groupId).toBeTruthy();
    expect(right.choice?.groupId).toBe(left.choice?.groupId);
    expect(right.choice?.branchId).not.toBe(left.choice?.branchId);
    const graph = prep.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose?.preparation).toBe("amount");
    expect(graph.actions[graph.primaryOwnership!.dose!.actionIndex].args).toContainEqual(
      expect.objectContaining({ role: "destination", text: "the palm" }));
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows.map(row => row.site?.text)).toEqual([undefined, "face", "wound", undefined]);
    expect(rows[0].doseAndRate?.[0]).toMatchObject(after ? {
      doseRange: { low: { value: 1 }, high: { value: 2 } }
    } : { doseQuantity: { value: 2, unit: "mL" } });
    expect(rows.slice(1).some(row => row.doseAndRate?.length)).toBe(false);
    expect(rows[3].timing?.repeat?.when).toEqual(times);
    if (after) expect(support.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "douche" }, polarity: AdvicePolarity.Negate }
    ]);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(required);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(required);
  }
});

it.each([
  ["and", "or", "; ", [0, 0, 1]],
  ["or", "and", "; ", [0, 1, 1]],
  ["or", "or", "; ", [0, 1, 2]],
  ["and", "or", ", ", [0, 0, 1]],
  ["or", "and", " ", [0, 1, 1]]
] as const)("keeps the selected branch endpoints across %s then %s with %j", (first, second, separator, grouping) => {
  const source = ["Pour 2 mL into the palm", "wash the hands " + first + " wash the face " +
    second + " apply to the wound", "use in the morning."].join(separator);
  const parsed = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00" }, limit: 2 };
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(5);
    expect(members[0].choice).toBeUndefined();
    expect(members[4].choice).toBeUndefined();
    const branches = members.slice(1, 4).map(member => member.choice!);
    expect(branches[0].groupId).toBeTruthy();
    expect(branches.every(branch => branch.groupId === branches[0].groupId)).toBe(true);
    const ordered = [...new Set(branches.map(branch => branch.branchId))];
    expect(branches.map(branch => ordered.indexOf(branch.branchId))).toEqual(grouping);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows.map(row => row.site?.text)).toEqual([undefined, "hands", "face", "wound", undefined]);
    expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows.slice(1).some(row => row.doseAndRate?.length)).toBe(false);
    expect(rows[4].timing?.repeat?.when).toEqual(["MORN"]);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(required);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(required);
  }
});

const longPreparation = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
  "rub to form foam; clean external intimate area; then rinse with clean water after use and ";

it.each([
  ["apply to the wound or wash the face", "wound", "face", false],
  ["apply to the wound or wash the face", "wound", "face", true],
  ["apply to the scalp or apply to the wound", "scalp", "wound", true],
  ["apply to the wound or apply to the scalp", "wound", "scalp", false],
  ["wash the face or wash the hands", "face", "hands", false]
] as const)("keeps the alternatives %s in order (%s, %s), extended course %s", (body, first, second, extended) => {
  const source = extended ? longPreparation + body +
    " after use; use in the morning in the evening. Do not douche the vagina" :
    "Pour 2 mL into the palm; " + body + "; use in the morning.";
  const times = extended ? ["MORN", "EVE"] : ["MORN"];
  const parsed = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", EVE: "18:00" }, limit: 3 };
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(4);
    const [prep, left, right, support] = members;
    expect(prep.choice).toBeUndefined();
    expect(support.choice).toBeUndefined();
    expect(left.choice?.groupId).toBeTruthy();
    expect(right.choice?.groupId).toBe(left.choice?.groupId);
    expect(right.choice?.branchId).not.toBe(left.choice?.branchId);
    const graph = prep.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose?.preparation).toBe("amount");
    expect(graph.actions[graph.primaryOwnership!.dose!.actionIndex].args).toContainEqual(
      expect.objectContaining({ role: "destination", text: "the palm" }));
    const rows = projectCanonicalCourse(course).fhir;
    // A procedure with an Activity has an instruction Site. It must
    // not be promoted to a second primary medication Site.
    const local = extended && second === "face";
    if (local) {
      const en = formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "short", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/wound or wash the face after use/i);
      expect(th).toContain("แผล หรือ ล้างใบหน้าหลังใช้");
    }
    expect(rows.map(row => row.site?.text)).toEqual([undefined, first, local ? undefined : second, undefined]);
    if (local) expect(right.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "wash" },
      args: [{ role: "site", text: "the face" }, { role: "activity", relation: "after", text: "use" }]
    }]);
    expect(rows[0].doseAndRate?.[0]).toMatchObject(extended ? {
      doseRange: { low: { value: 1 }, high: { value: 2 } }
    } : { doseQuantity: { value: 2, unit: "mL" } });
    expect(rows.slice(1).some(row => row.doseAndRate?.length)).toBe(false);
    expect(rows.slice(1, 3).map(row => row.timing?.repeat?.when)).toEqual([undefined, undefined]);
    expect(rows[3].timing?.repeat?.when).toEqual(times);
    if (extended) {
      expect(members.slice(0, 3).every((member: CanonicalAdministration) => !member.syntax?.instructionGraph?.actions.some(action =>
        action.predicate.lemma === "douche"))).toBe(true);
      for (const locale of ["en", "th"]) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label.split(locale === "en" ? "in the morning" : "ตอนเช้า")).toHaveLength(2);
        expect(label.split(locale === "en" ? "in the evening" : "ตอนเย็น")).toHaveLength(2);
      }
    }
    if (extended) expect(support.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "douche" }, polarity: AdvicePolarity.Negate }
    ]);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(required);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(required);
  }
});

it("keeps the two after-use dependencies and the alternative between wash and rinse", () => {
  const source = longPreparation +
    "wash the face or rinse the wound after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      "shake", "pour", "mix", "rub", "clean", "rinse", "wash", "rinse", "douche"
    ]);
    expect(graph.actions[5].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    expect(graph.actions[6].args).toMatchObject([{ role: "site", text: "the face" }]);
    expect(graph.actions[7].args).toMatchObject([
      { role: "site", text: "the wound" }, { role: "activity", relation: "after", text: "use" }
    ]);
    expect(graph.actions[8].polarity).toBe(AdvicePolarity.Negate);
    expect(graph.connectorSpans?.filter(link => link.actionEndpoints)).toMatchObject([
      { coordination: "conjunction", actionEndpoints: { leftActionIndex: 5, rightActionIndex: 6 } },
      { coordination: "disjunction", actionEndpoints: { leftActionIndex: 6, rightActionIndex: 7 } }
    ]);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site).toBeUndefined();
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
  }
});

it("keeps the face application and wound procedure as distinct choices with one neutral support", () => {
  const source = "Pour 2 mL into the palm; apply to the face or wash the wound; use in the morning.";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    const [prep, left, right, support] = members;
    expect(prep.choice).toBeUndefined();
    expect(support.choice).toBeUndefined();
    expect(left.choice?.groupId).toBeTruthy();
    expect(right.choice?.groupId).toBe(left.choice?.groupId);
    expect(right.choice?.branchId).not.toBe(left.choice?.branchId);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows.map(row => row.site?.text)).toEqual([undefined, "face", "wound", undefined]);
    expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows.slice(1).some(row => row.doseAndRate?.length)).toBe(false);
    expect(rows[3].timing?.repeat?.when).toEqual(["MORN"]);
  }
});

it.each([
  ["wash", "rinse"],
  ["rinse", "wash"]
])("keeps both objects and the shared measured support for %s or %s", (first, second) => {
  const source = "Pour 2 mL into the palm; " + first + " the face or " + second + " the wound; use in the morning.";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", first, second]);
    expect(graph.actions[1].args[0]).toMatchObject({ role: "site", text: "the face" });
    expect(graph.actions[2].args[0]).toMatchObject({ role: "site", text: "the wound" });
    expect(graph.connectorSpans?.filter(e => e.actionEndpoints)).toMatchObject([
      { coordination: "disjunction", actionEndpoints: { leftActionIndex: 1, rightActionIndex: 2 } }
    ]);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site).toBeUndefined();
    expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
    expect(row.timing?.repeat?.when).toEqual(["MORN"]);
  }
});

it("distinguishes the preceding rinse activity from the application window at a coded Site", () => {
  const source = longPreparation +
    "apply to the scalp before use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 1, preparation: "amount" }, administrationActionIndex: 6
    });
    expect(graph.actions[5].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "after", text: "use"
    }));
    expect(graph.actions[6].args).toMatchObject([{ role: "site", text: "the scalp" }]);
    expect(graph.actions[7].polarity).toBe(AdvicePolarity.Negate);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site?.text).toBe("scalp");
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(row.timing?.repeat?.extension).toContainEqual(expect.objectContaining({
      extension: expect.arrayContaining([expect.objectContaining({ url: "relation", valueCode: "before" })])
    }));
  }
});

it.each(["after", "before"])("carries the initial transfer across the procedure to an application %s use", relation => {
  const source = "Pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
    "apply to the wound " + relation + " use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      "pour", "mix", "rub", "clean", "rinse", "apply", "douche"
    ]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 0, preparation: "amount" }, administrationActionIndex: 5
    });
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(graph.actions[4].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    expect(graph.actions[6].polarity).toBe(AdvicePolarity.Negate);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site?.text).toBe("wound");
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(row.timing?.repeat?.extension).toContainEqual(expect.objectContaining({
      extension: expect.arrayContaining([expect.objectContaining({ url: "relation", valueCode: relation })])
    }));
  }
});
