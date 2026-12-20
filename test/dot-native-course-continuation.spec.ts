import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 8, durationValue: 5, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet at 08:00 and 2 tablets at 20:00, continue for 3 days", [3, 3], [1, 2, 1, 2, 1, 2], 9],
  ["1 tablet at 08:00; 2 tablets at 20:00, persist for 3 days", [undefined, 3], [1, 2, 1, 2, 1, 2, 1, 1], 11],
  ["2 tablets evening, continue for 3 days", [3], [2, 2, 2], 6],
  ["Take 1 tablet daily for 1 day and 2 tablets nightly, continue for 3 days", [1, 3], [1, 2, 2, 2], 7]
] as const)("uses the selected course and preserves independent regimens: %s", (source, lengths, expected, total) => {
  const p = parseSig(source, { instructionActionMap: { persist: { code: "continue-treatment", semanticClass: "course",
    display: "Continue treatment", procedural: true, argumentParser: "duration", realizer: "duration" } } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(members.map(a => a.schedule?.recurrence?.courseLength?.value)).toEqual(lengths);
    expect(nextDueDosesDetailed(wire, query).map(r => r.administration.amounts?.[0]?.quantity?.value)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: wire, ...query }).totalUnits).toBe(total);
  }
});

it("preserves mutually exclusive branches when a continuation extends the selected course", () => {
  const p = parseSig("Take 1 tablet at 08:00 or 2 tablets at 20:00, continue for 3 days");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), members = importCanonicalCourse(wire).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].choice!.groupId).toBe(members[1].choice!.groupId);
    expect(members[0].choice!.branchId).not.toBe(members[1].choice!.branchId);
    for (let i = 0; i < members.length; i++) {
      const c = members[i].choice!, alternativeChoices = { [c.groupId]: c.branchId };
      expect(nextDueDosesDetailed(wire, { ...query, alternativeChoices }).map(r => r.administration.amounts?.[0]?.quantity?.value))
        .toEqual([i + 1, i + 1, i + 1]);
      expect(calculateTotalUnits({ dosage: wire, ...query, alternativeChoices }).totalUnits).toBe(3 * (i + 1));
    }
  }
});

it("does not turn a negated continuation into an affirmative course", () => {
  const p = parseSig("Take 1 tablet daily and 2 tablets nightly, do not continue for 3 days");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    expect(course.stages.flatMap(s => s.administrations).map(a => a.schedule?.recurrence?.courseLength)).toEqual([undefined, undefined]);
    expect(course.instruction).toContain("do not continue for 3 days");
  }
});

it("keeps a registered closed Course and its selected product beside the existing amount", () => {
  const source = "Take 2 tablets every evening. Persist this medication for 5 days.";
  const parsed = parseSig(source, { instructionActionMap: { persist: {
    code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
    procedural: true, argumentParser: "result", realizer: "result"
  } } });
  const q = { ...query, durationValue: 8, limit: 12 };
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(wire);
    const members = course.stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(members[0].schedule?.recurrence?.courseLength?.value).toBe(5);
    const action = members[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "continue-treatment");
    const productStart = source.indexOf("this medication");
    expect(action?.args).toContainEqual(expect.objectContaining({ text: "this medication", conceptId: "product",
      span: { start: productStart, end: productStart + "this medication".length } }));
    expect(nextDueDosesDetailed(wire, q)).toHaveLength(5);
    expect(calculateTotalUnits({ dosage: wire, ...q }).totalUnits).toBe(10);
  }
});

it.each([
  ["Take 2 tablets daily. Continue for 5 days if dizziness recurs.", false, false],
  ["Take 2 tablets daily. Continue for the next 5 days after breakfast if dizziness recurs.", true, false],
  ["Take 2 tablets daily. Persist this medication for 5 days after breakfast if dizziness recurs.", true, false],
  ["Take 2 tablets daily. Continue for 5 days after breakfast if dizziness recurs. Take 1 capsule nightly.", true, true]
] as const)("keeps a selected condition on its actual continuation, not the other dose: %s", (source, timed, following) => {
  const parsed = parseSig(source, { instructionActionMap: { persist: {
    code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
    procedural: true, argumentParser: "result", realizer: "result"
  } } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(members.length).toBe(following ? 2 : 1);
    const main = members[0];
    expect(main.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(main.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(main.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(main.schedule?.recurrence?.anchors).toBeUndefined();
    const graph = main.syntax?.instructionGraph!;
    const target = graph.actions.findIndex(a => a.predicate.lemma === "continue-treatment");
    expect(target).toBeGreaterThanOrEqual(0);
    expect(graph.actions[target].args).toContainEqual(expect.objectContaining({ role: "duration",
      quantity: { value: 5, unit: "d" } }));
    if (timed) expect(graph.actions[target].args).toContainEqual(expect.objectContaining({ role: "time",
      relation: "after", text: "breakfast" }));
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: target,
      condition: expect.objectContaining({ text: "dizziness recurs" }) }));
    if (!following) {
      const due = nextDueDosesDetailed(wire, { ...query, durationValue: 8 });
      expect(due.map(d => d.administration.amounts?.[0].quantity.value)).toEqual(Array(8).fill(2));
    } else {
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
      expect(members[1].syntax?.instructionGraph?.actions).toBeUndefined();
    }
  }
});

it.each([["Continue", 2], ["Persist", 4]] as const)(
  "retains every independently declared continuation before the next dose: %s", (verb, groups) => {
    const clauses: string[] = [];
    const expected: [number, number][] = [];
    for (let i = 0; i < groups; i++) {
      const amount = i + 1, duration = i + 4;
      const time = String(i + 8).padStart(2, "0") + ":00";
      clauses.push("Take " + amount + " tablet" + (i ? "s" : "") + " at " + time +
        " daily. " + verb + " this medication for " + duration + " days.");
      expected.push([amount, duration]);
    }
    const parsed = parseSig(clauses.join(" "), { instructionActionMap: { persist: {
      code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
      procedural: true, argumentParser: "result", realizer: "result"
    } } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const rows = course.stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(groups);
      expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value]))
        .toEqual(expected);
      for (let i = 0; i < rows.length; i++) {
        const instructions = rows[i].syntax?.instructionGraph?.actions ?? [];
        const durations = instructions.flatMap(a => a.args.filter(x => x.role === "duration"));
        expect(durations.map(d => d.quantity?.value)).toEqual([expected[i][1]]);
      }
    }
  });

it.each([
  ["and then stop", "stop"],
  ["and then contact the clinic", "contact"],
  ["and take 3 capsules", undefined]
] as const)("retains both measured recipients through the continuation and successor %s", (tail, advice) => {
  const text = "Take 1 tablet daily. Take 2 capsules nightly. Continue for 5 days " + tail + ".";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows.map(a => a.amounts?.[0].quantity.value)).toEqual(advice ? [1, 2] : [1, 2, 3]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const recurrence = rows[1].schedule?.recurrence;
    expect(recurrence?.anchors).toEqual(["NIGHT"]);
    expect(recurrence?.courseLength?.value).toBe(5);
    expect(recurrence?.courseLength?.unit).toMatch(/^d(?:ays?)?$/u);
    expect(rows[1].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))
      .toEqual(advice ? ["continue-treatment", advice] : ["continue-treatment"]);
    if (rows.length === 3) expect(rows[2].schedule?.recurrence?.courseLength).toBeUndefined();
  }
});

it.each(["Continue", "Persist"] as const)(
  "keeps each native Event and Duration on its measured recipient across repeated %s clauses", verb => {
    const source = "Take 1 tablet daily. " + verb + " this medication for 4 days after breakfast. " +
      "Take 2 capsules daily. " + verb + " this medication for 5 days before dinner. " +
      "Take 1 capsule daily. " + verb + " this medication for 6 days after lunch.";
    const parsed = parseSig(source, { instructionActionMap: { persist: {
      code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
      procedural: true, argumentParser: "result", realizer: "result"
    } } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const rows = course.stages.flatMap(s => s.administrations);
      expect(rows.map(a => [a.amounts?.[0].quantity.value, a.amounts?.[0].quantity.unit,
        a.schedule?.recurrence?.courseLength?.value, a.schedule?.recurrence?.anchors]))
        .toEqual([[1, "tab", 4, ["PCM"]], [2, "cap", 5, ["ACV"]], [1, "cap", 6, ["PCD"]]]);
      expect(rows.map(a => a.syntax?.instructionGraph?.actions[0].args
        .find(x => x.role === "time")?.text)).toEqual(["breakfast", "dinner", "lunch"]);
    }
  });

it.each([
  ["Take 1 tablet daily. Continue for 4 days after breakfast if dizziness recurs. " +
    "Take 2 capsules daily. Continue for 5 days before dinner.", [undefined, 5], ["dizziness recurs", undefined]],
  ["Take 1 tablet daily. Continue for 4 days after breakfast if dizziness recurs. " +
    "Take 2 capsules nightly. Continue for 5 days before dinner if pain returns. Take 1 capsule at bedtime.",
    [undefined, undefined, undefined], ["dizziness recurs", "pain returns", undefined]]
] as const)("preserves each guarded annex and the genuine next recipient: %s", (source, courseLengths, conditions) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows.map(a => a.amounts?.[0].quantity.value)).toEqual(conditions.length === 2 ? [1, 2] : [1, 2, 1]);
    expect(rows.map(a => a.schedule?.recurrence?.courseLength?.value)).toEqual(courseLengths);
    expect(rows.map(a => a.syntax?.instructionGraph?.relations?.find(x => x.kind === "if")?.condition?.text))
      .toEqual(conditions);
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(conditions.length === 2 ? ["ACV"] : ["NIGHT"]);
    if (rows.length === 3) expect(rows[2].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});

it.each([
  ["Take 1 tablet daily. Continue for 5 days after breakfast or after dinner.", ["PCM", "PCV"]],
  ["Take 1 tablet daily. Persist this medication for 5 days after breakfast or before dinner.", ["PCM", "ACV"]],
  ["Take 1 tablet daily. Continue for 5 days after breakfast or lunch or before dinner.", ["PCM", "PCD", "ACV"]],
  ["รับประทาน 1 เม็ดทุกวัน. กินต่อเนื่อง 5 วัน หลังอาหารเช้าหรือก่อนอาหารเย็น", ["PCM", "ACV"]]
] as const)("retains the same dose, duration and each Time choice: %s", (source, anchors) => {
  const parsed = parseSig(source, { instructionActionMap: { persist: {
    code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
    procedural: true, argumentParser: "result", realizer: "result"
  } } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const eventClock = { PCM: "08:30", PCD: "13:30", PCV: "19:30", ACV: "17:30" };
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual(anchors.map(() => 1));
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(anchors.length);
    for (let i = 0; i < rows.length; i++) {
      const { choice, schedule, syntax } = rows[i];
      expect(choice?.groupId).toBeTruthy();
      expect(choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(schedule?.recurrence).toMatchObject({ courseLength: { value: 5 }, anchors: [anchors[i]] });
      expect(schedule?.recurrence?.offset).toBeUndefined();
      expect(syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("continue-treatment");
      expect(nextDueDoses(wire, { ...query, limit: 1, eventClock, alternativeChoices: { [choice!.groupId]: choice!.branchId } }))
        .toEqual(["2027-01-01T" + eventClock[anchors[i]] + ":00+00:00"]);
    }
  }
});

it("selects both conjunctive Time arguments without opening an alternative", () => {
  const parsed = parseSig("Take 1 tablet twice daily. Continue for 5 days after breakfast and before dinner.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, courseLength: { value: 5 }, anchors: ["PCM", "ACV"] });
    expect(nextDueDoses(wire, { ...query, limit: 2, eventClock: { PCM: "08:30", ACV: "17:30" } }))
      .toEqual(["2027-01-01T08:30:00+00:00", "2027-01-01T17:30:00+00:00"]);
  }
});

it("keeps an anchored Course choice guarded and a following dose independent", () => {
  const parsed = parseSig("Take 1 tablet daily. Continue for 5 days after breakfast or before dinner if dizziness recurs. Take 2 capsules nightly.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2]);
    expect(rows.map(row => row.choice)).toEqual([undefined, undefined]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength)).toEqual([undefined, undefined]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([undefined, ["NIGHT"]]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(edge => edge.kind === "if")?.condition?.text).toBe("dizziness recurs");
    expect(graph?.actions[0].args.find(argument => argument.role === "time")?.text).toBe("after breakfast or before dinner");
  }
});
