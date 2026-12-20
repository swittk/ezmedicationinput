import { expect, it } from "vitest";
import { formatSig, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet at 14:00 and 2 tablets after 20:00.", "after 20:00", false],
  ["Take 1 capsule at 14:00 or 2 capsules before 20:00.", "before 20:00", true],
  ["รับประทาน 1 เม็ด เวลา 14:00 และ 2 เม็ด ก่อน 20:00.", "ก่อน 20:00", false],
  ["รับประทาน 1 เม็ด เวลา 14:00 หรือ 2 เม็ด หลัง 20:00.", "หลัง 20:00", true]
] as const)("carries the second amount's directional clock without scheduling it exactly: %s", (source, bound, alternative) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.clocks)).toEqual([["14:00:00"], undefined]);
    expect(rows.map(r => r.additionalInstructions?.map(instruction => instruction.text) ?? [])).toEqual([[], [bound]]);
    if (alternative) {
      const from = "2027-01-04T00:00:00Z";
      const query = { from, orderedAt: from, timeZone: "UTC", limit: 1 };
      expect(() => nextDueDosesDetailed(form, query))
        .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice!.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice!.branchId);
    } else {
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice).toBeUndefined();
    }
  }
});

it("keeps successive bounds with their own measured amounts", () => {
  const p = parseSig("Take 1 tablet at 14:00 and 2 tablets before 20:00 and 3 tablets after 22:00.");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks,
      r.additionalInstructions?.map(instruction => instruction.text)])).toEqual([
      [1, ["14:00:00"], undefined], [2, undefined, ["before 20:00"]], [3, undefined, ["after 22:00"]]
    ]);
  }
});

it.each(["and", "or"])("keeps every measured %s position with one registered Method and no repeated verb", link => {
  const parts = ["Take 1 cinder at 08:00"];
  const expected: [number, string | undefined, string | undefined][] = [[1, "08:00:00", undefined]];
  for (let i = 1; i <= 12; i++) {
    const t = String(8 + i).padStart(2, "0") + ":00";
    const relation = ["at", "before", "after"][i % 3];
    const bound = relation === "at" ? undefined : relation + " " + t;
    parts.push((i + 1) + " cinder " + relation + " " + t);
    expected.push([i + 1, bound ? undefined : t + ":00", bound]);
  }
  const p = parseSig(parts.join(" " + link + " ") + ".", { unitMap: { cinder: "tab" } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks?.[0],
      r.additionalInstructions?.[0]?.text])).toEqual(expected);
    expect(rows.every(r => r.route?.text === "by mouth")).toBe(true);
    if (link === "or") {
      expect(new Set(rows.map(r => r.choice?.branchId)).size).toBe(rows.length);
      expect(rows.every(r => !!r.choice && r.choice.groupId === rows[0].choice!.groupId)).toBe(true);
    } else expect(rows.every(r => !r.choice)).toBe(true);
  }
});

it.each([
  ["3 g to left elbow 5 minutes after 09:00.", "5 minutes after 09:00:00", "5 นาทีหลัง09:00:00"],
  ["2 drops in left eye 1 hour before 10:15.", "1 hour before 10:15:00", "1 ชั่วโมงก่อน10:15:00"],
  ["2 หยด ตาซ้าย 10 นาที ก่อน 08:00", "10 minutes before 08:00:00", "10 นาทีก่อน08:00:00"]
])("preserves the measured clock bound without making it an exact dosing time: %s", (source, en, th) => {
  const p = parseSig(source);
  for (const wire of [p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const fresh = JSON.parse(JSON.stringify(wire));
    const row = importCanonicalCourse(fresh).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    expect(row.syntax?.additionalInstructions?.[0].i18n).toMatchObject({ en, th });
    expect(formatSig(fresh, "long", { locale: "en" })).toContain(en);
    expect(formatSig(fresh, "long", { locale: "th" })).toContain(th);
  }
});

it("uses the registered time renderer for an unheaded measured bound", () => {
  const stock = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({ ...stock, directTime: (text, argument, relation, locale) =>
      argument?.quantity ? text + " " + relation + " " + argument.normalized + " per chart" :
        stock.directTime?.(text, argument, relation, locale) });
    const p = parseSig("3 g to left elbow 5 minutes after 09:00.");
    expect(formatSig(JSON.parse(JSON.stringify(p.fhirNext)), "long", { locale: "en" }))
      .toContain("5 minutes after 09:00:00 per chart");
  } finally { registerInstructionActionLocaleAdapter(stock); }
});

it.each([
  ["Apply 1 g to treatment patch 30 minutes before 08:30 or 3 g to left elbow 5 minutes after 09:00.",
    "treatment patch", "left elbow", "6064005", "6064005", 3, "30 minutes before 08:30", "5 minutes after 09:00", true],
  ["Take 1 tablet by mouth 15 minutes before 08:30 and 3 g to left elbow 5 minutes after 09:00.",
    undefined, "left elbow", "26643006", undefined, 3, "15 minutes before 08:30", "5 minutes after 09:00", false],
  ["Take 1 tablet by mouth 15 minutes before 08:30 or 2 drops in left eye 5 minutes before 10:15.",
    undefined, "left eye", "26643006", "54485002", 2, "15 minutes before 08:30", "5 minutes before 10:15", true],
  ["หยอด 1 หยด ในตาขวา 15 นาที หลัง 08:30 หรือ 2 หยด ตาซ้าย 5 นาที ก่อน 10:15.",
    "right eye", "left eye", "54485002", "54485002", 2, "15 นาที หลัง 08:30", "5 นาที ก่อน 10:15", true]
] as const)("keeps the two measured clocks on the separately selected recipients: %s",
  (source, site1, site2, route1, route2, amount, bound1, bound2, choice) => {
    const parsed = parseSig(source, { siteCodeMap: { "treatment patch": { text: "treatment patch",
      coding: { system: "urn:clinic:sites", code: "custom", display: "Treatment patch" }, routeHint: "6064005" } } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => [r.amounts?.[0].quantity.value, r.target?.text, r.route?.coding?.[0].code,
        r.schedule?.recurrence?.clocks])).toEqual([[1, site1, route1, undefined], [amount, site2, route2, undefined]]);
      expect(rows[0].syntax?.instructionGraph?.actions[0].args.find(a => a.role === "time")?.text).toBe(bound1);
      expect(rows[1].additionalInstructions?.map(x => x.text)).toEqual([bound2]);
      if (choice) {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice!.groupId);
        expect(rows[1].choice?.branchId).not.toBe(rows[0].choice!.branchId);
      } else expect(rows.map(r => r.choice)).toEqual([undefined, undefined]);
    }
  });

it.each(["and", "or"])("a later explicitly routed Action does not govern the earlier omitted Method: %s", link => {
  const parts = [
    "Apply 1 g to right knee 30 minutes before 08:30", "3 g to left elbow 5 minutes after 09:00",
    "2 drops in left eye 5 minutes before 10:15", "take 2 tablets by mouth 10 minutes before 07:00"
  ];
  const parsed = parseSig(parts.join(" " + link + " ") + ".");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity.value, r.amounts?.[0]?.quantity.unit,
      r.target?.text, r.route?.coding?.[0]?.code])).toEqual([
      [1, "g", "right knee", "6064005"], [3, "g", "left elbow", "6064005"],
      [2, "drop", "left eye", "54485002"], [2, "tab", undefined, "26643006"]
    ]);
    expect(rows.map(r => r.syntax?.instructionGraph?.actions[0]?.args.find(a => a.role === "time")?.text ??
      r.additionalInstructions?.[0]?.text)).toEqual([
      "30 minutes before 08:30", "5 minutes after 09:00", "5 minutes before 10:15", "10 minutes before 07:00"
    ]);
    expect(rows.some(r => r.schedule?.recurrence?.clocks?.length)).toBe(false);
    if (link === "or") {
      expect(rows.every(r => r.choice && r.choice.groupId === rows[0].choice?.groupId)).toBe(true);
      expect(new Set(rows.map(r => r.choice?.branchId)).size).toBe(4);
    } else expect(rows.some(r => r.choice)).toBe(false);
  }
});

it.each(["and", "or"])("does not donate an incompatible Method to a separately routed dose: %s", link => {
  const parts = [
    "Apply 1 g to right knee 30 minutes before 08:30", "apply 1 g to skin 1 hour after 10:30",
    "take 2 tablets by mouth 10 minutes before 07:00", "2 drops in study eye 5 minutes before 10:15"
  ];
  const parsed = parseSig(parts.join(" " + link + " ") + ".", { siteCodeMap: {
    "study eye": { text: "study eye", coding: { system: "urn:clinic:sites", code: "study-eye",
      display: "Study eye" }, routeHint: "54485002" }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.method?.text, row.amounts?.[0]?.quantity.value, row.route?.coding?.[0]?.code])).toEqual([
      ["Apply", 1, "6064005"], ["Apply", 1, "6064005"], ["Take", 2, "26643006"], [undefined, 2, "54485002"]
    ]);
    expect(rows[3].target?.coding?.[0]?.code).toBe("study-eye");
    expect(rows[3].additionalInstructions?.map(r => r.text)).toEqual(["5 minutes before 10:15"]);
    expect(rows[3].schedule?.recurrence?.clocks).toBeUndefined();
    if (link === "or") {
      expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
      expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(4);
    } else expect(rows.every(row => !row.choice)).toBe(true);
  }
});
