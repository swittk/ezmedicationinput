import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";
import { followingCourseDurationHeaderAt } from "../src/hpsg/timing-lexicon";
import { lexInput } from "../src/lexer/lex";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet daily for the first 3 days", 3, "d", 3],
  ["For the first 3 days take 1 tablet daily", 3, "d", 3],
  ["Take 1 tablet daily for first 2 days", 2, "d", 2],
  ["Take 1 tablet daily for the first two weeks", 2, "wk", 4],
  ["Take 1 tablet daily for the initial 3 days", 3, "d", 3],
  ["Take 1 tablet daily for the first 3 days then 2 tablets daily", 3, "d", 5],
  ["Put 1 drop right eye every hour for the first 2 days then every 4 hours", 2, "d", 60]
] as const)("uses the initial cardinal as the first course length in %s", (source, value, unit, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(source.includes("then") ? 2 : 1);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    const length = first.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(value);
    expect(length?.code ?? length?.unit).toBe(unit);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    for (const due of nextDueDosesDetailed(dosage, query)) expect(due.asNeeded).toBeFalsy();
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).not.toMatch(/as needed|เมื่อจำเป็น/iu);
  }
});

it("keeps explicit PRN and the initial duration on a dependent repeat", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets every morning for the first 3 days PRN")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", text: "2 tablets" }, { role: "time", text: "every morning" },
      { role: "duration", text: "for the first 3 days" }, { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["the first dose", "the first 3 headaches", "the first 3 days of each month",
  "the first 3 days after surgery"])("does not license a standalone course header for %s", phrase => {
  expect(followingCourseDurationHeaderAt(lexInput("for " + phrase), 0)).toBeUndefined();
});

it.each([
  ["for the first week", "wk", ""],
  ["for first day", "d", ""],
  ["for the initial week", "wk", ""],
  ["for the first week", "wk", "PRN"],
  ["for first day", "d", "as needed"]
])("keeps the counted procedure's duration local in %s %s %s", (text, unit, indication) => {
  const source = "Take 1 tablet now, repeat 2 blood tests every morning " + text + (indication ? " " + indication : "");
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 blood tests" }, { role: "time", text: "every morning" },
      { role: "duration", text, quantity: { value: 1, unit } },
      ...(indication ? [{ role: "manner", text: indication }] : [])
    ]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/for 1 (?:week|day)/giu)).toHaveLength(1);
    expect(label.indexOf("for 1")).toBeGreaterThan(label.indexOf("blood tests"));
  }
});

it.each([["for the first week", "wk"], ["for first day", "d"]])(
  "keeps %s on a dependent measured repeat without executing an extra dose", (text, unit) => {
    for (const dosage of views("Take 1 tablet now, repeat 2 tablets every morning " + text + " PRN")) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const first = stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "amount", text: "2 tablets" }, { role: "time", text: "every morning" },
        { role: "duration", text, quantity: { value: 1, unit } }, { role: "manner", text: "PRN" }
      ]);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each(["the first week of each month", "first day after surgery", "the first day or two"])(
  "keeps the qualified period open in %s", phrase => {
    expect(followingCourseDurationHeaderAt(lexInput("for " + phrase), 0)).toBeUndefined();
  });

it.each([" now, ", " now then ", " now; ", " now or "])(
  "keeps a bounded initial period on the indicated repeat after %s", link => {
    const source = "Take 1 tablet" + link + "repeat twice daily for the first week PRN";
    for (const dosage of views(source)) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      const choice = link.includes("or");
      expect(members).toHaveLength(choice ? 2 : 1);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(members[0].asNeeded).toBeFalsy();
      expect(members[choice ? 1 : 0].syntax!.instructionGraph!.actions[0].args).toMatchObject([
        { role: "time", coding: { code: "BID" } },
        { role: "duration", text: "for the first week", quantity: { value: 1, unit: "wk" } },
        { role: "manner", text: "PRN" }
      ]);
      const code = choice ? "alternative-choice-required" : "timing-required";
      if (choice) expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code }));
      else expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code }));
    }
  }
);

it.each(["repeat", "repeat 2 tablets", "repeat the dose", "repeat 2 blood tests"])(
  "preserves initial and maximum duration qualifications on %s", head => {
    for (const bound of ["for first day", "for up to 3 days", "for at most 3 days"]) {
      const upper = bound !== "for first day";
      const source = "Take 1 tablet now, " + head + " twice daily " + bound + " PRN";
      for (const dosage of views(source)) {
        const stages = importCanonicalCourse(dosage).stages;
        expect(stages.map(s => s.administrations.length), source).toEqual([1]);
        const row = stages[0].administrations[0];
        expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(row.asNeeded).toBeFalsy();
        const args = row.syntax!.instructionGraph!.actions[0].args;
        const duration = args.find(a => a.role === "duration");
        expect(duration).toMatchObject({ text: bound, quantity: { value: upper ? 3 : 1, unit: "d" } });
        expect(duration?.quantity?.comparator).toBe(upper ? "<=" : undefined);
        expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
        expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
        if (head.includes("blood")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
        else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
        if (upper) {
          expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("at most 3 days");
          if (!head.includes("blood"))
            expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ไม่เกิน 3 วัน");
        }
      }
    }
  }
);

it.each([
  ["Take 1 tablet now, repeat twice daily", "for week 2", "wk", true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "for the second week", "wk", true],
  ["Take 1 tablet now, repeat the dose twice daily", "for week two", "wk", true],
  ["Take 1 tablet now, repeat 2 blood tests twice daily", "for week 2", "wk", false],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "for the third day", "d", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "สำหรับสัปดาห์ที่ 2", "wk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "เฉพาะสัปดาห์ที่ 2", "wk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "สัปดาห์ที่ 2", "wk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "ในสัปดาห์ที่ 2", "wk", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง", "วันที่ 2", "d", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "เฉพาะสัปดาห์ที่ 1", "wk", true],
  ["Take 1 tablet now, repeat twice daily", "week 2", "wk", true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "on day 2", "d", true],
  ["Take 1 tablet now, repeat 2 blood tests twice daily", "in week 2", "wk", false]
] as const)("leaves the mandatory dose at the origin in %s %s PRN", (head, period, unit, open) => {
  const source = head + " " + period + " PRN";
  const window = { ...query, durationValue: 14 };
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const initial = stages[0].administrations[0];
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = initial.syntax!.instructionGraph!.actions[0].args;
    expect(args[args.length - 3]).toMatchObject({ role: "time", coding: { code: "BID" } });
    expect(args[args.length - 2]).toMatchObject({
      role: "duration", text: period, relation: "for", authoredPhrase: true, quantity: { value: 1, unit }
    });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    const label = formatSig(dosage, "long", { locale: head.startsWith("กิน") ? "th" : "en", realizationMode: "normalized" });
    expect(label.split(period)).toHaveLength(2);
    expect(nextDueDosesDetailed(dosage, window).map(d => [d.time, d.asNeeded]))
      .toEqual([["2027-01-01T00:00:00+00:00", false]]);
    if (open) expect(() => calculateTotalUnits({ dosage, ...window }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ dosage, ...window }).totalUnits).toBe(1);
  }
});

it.each([
  "Take 1 tablet now, take 2 tablets twice daily for week 2 PRN",
  "Take 1 tablet now, take 2 tablets twice daily in week 2 PRN",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง เฉพาะสัปดาห์ที่ 2 PRN"
])("keeps an independently prescribed second-week dose on its own calendar in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const length = rows[1].schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(1);
    expect(length?.code ?? length?.unit).toBe("wk");
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 32 });
    expect(due).toHaveLength(15);
    expect(due[0]).toMatchObject({ time: "2027-01-01T00:00:00+00:00", asNeeded: false });
    expect(due[1]).toMatchObject({ time: "2027-01-08T08:00:00+00:00", asNeeded: true });
    expect(due[14]).toMatchObject({ time: "2027-01-14T20:00:00+00:00", asNeeded: true });
  }
});

it.each(["for the next 3 days", "for 3 days max 3 doses"])(
  "keeps the guarded course on the second measured command with %s", tail => {
    const source = "Take 1 tablet now, take 2 tablets daily if needed " + tail;
    const next = tail === "for the next 3 days";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual(next ? [1, 1] : [2]);
      const initial = stages[0].administrations[0];
      const later = next ? stages[1].administrations[0] : stages[0].administrations[1];
      expect(initial.asNeeded).toBeFalsy();
      expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(initial.schedule?.recurrence?.countMax).toBeUndefined();
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(later.asNeeded).toBe(true);
      expect(later.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 3 }
      });
      expect(later.schedule?.recurrence?.countMax).toBe(next ? undefined : 3);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      if (next) {
        expect(en).toContain("Then take 2 tablets");
        expect(th).toContain("จากนั้นรับประทานครั้งละ 2 เม็ด");
      } else {
        expect(en.split("up to 3 doses")).toHaveLength(2);
        expect(th.split("ไม่เกิน 3 ครั้ง")).toHaveLength(2);
      }
      expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.asNeeded])).toEqual([
        ["2027-01-01T00:00:00+00:00", false], ["2027-01-01T09:00:00+00:00", true],
        ["2027-01-02T09:00:00+00:00", true], ["2027-01-03T09:00:00+00:00", true]
      ]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(7);
    }
  }
);

it.each([
  ["Take 1 tablet now, repeat 2 tablets twice daily", "week 2 onwards", 7, true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "from week 2", 7, true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "from the second week", 7, true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "starting week 2", 7, true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "day 2 onwards", 1, true],
  ["Take 1 tablet now, repeat 2 tablets twice daily", "week 1 onwards", 0, true],
  ["Take 1 tablet now, repeat twice daily", "week 2 onwards", 7, true],
  ["Take 1 tablet now, repeat 2 blood tests twice daily", "week 2 onwards", 7, false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "สัปดาห์ที่ 2 เป็นต้นไป", 7, true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "ตั้งแต่สัปดาห์ที่ 2", 7, true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "ตั้งแต่สัปดาห์ที่ 2 เป็นต้นไป", 7, true],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง", "สัปดาห์ที่ 2 เป็นต้นไป", 7, true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "วันที่ 2 เป็นต้นไป", 1, true]
] as const)("retains an open onset on %s %s PRN", (head, text, days, open) => {
  const window = { ...query, durationValue: 16 };
  for (const dosage of views(head + " " + text + " PRN")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args.slice(-3)).toMatchObject([
      { role: "time", coding: { code: "BID" } },
      { role: "time", normalized: "treatment-day-start", text, authoredPhrase: true, quantity: { value: days, unit: "d" } },
      { role: "manner", text: "PRN" }
    ]);
    if (!open) expect(args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
    const label = formatSig(dosage, "long", { locale: head.startsWith("กิน") ? "th" : "en", realizationMode: "normalized" });
    expect(label.split(text)).toHaveLength(2);
    expect(nextDueDosesDetailed(dosage, window).map(d => [d.time, d.asNeeded]))
      .toEqual([["2027-01-01T00:00:00+00:00", false]]);
    if (open) expect(() => calculateTotalUnits({ dosage, ...window }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ dosage, ...window }).totalUnits).toBe(1);
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 tablets twice daily", "week 2 forward", "if vomiting"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง", "สัปดาห์ที่ 2 เป็นต้นไป", "หากอาเจียน"]
] as const)("keeps the predicate and onset on %s %s %s", (head, onset, guard) => {
  for (const dosage of views([head, onset, guard].join(" "))) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2 } }, { role: "time", coding: { code: "BID" } },
      { role: "time", text: onset, quantity: { value: 7, unit: "d" } }
    ]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.asNeeded]))
      .toEqual([["2027-01-01T00:00:00+00:00", false]]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Take 1 tablet now, take 2 tablets twice daily week 2 onwards PRN",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง สัปดาห์ที่ 2 เป็นต้นไป PRN",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง ตั้งแต่สัปดาห์ที่ 2 PRN"
])("opens an independent calendar at day eight without an invented end in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[1].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(rows[1].asNeeded).toBe(true);
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 16 });
    expect(due[0]).toMatchObject({ time: "2027-01-01T00:00:00+00:00", asNeeded: false });
    expect(due[1]).toMatchObject({ time: "2027-01-08T08:00:00+00:00", asNeeded: true });
    expect(due[15]).toMatchObject({ time: "2027-01-15T08:00:00+00:00", asNeeded: true });
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  ["On day 4 take 1 tablet twice daily", "en", 4, 2],
  ["วันที่ 4 รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง", "th", 4, 2],
  ["On day 4, take 1 tablet at 08:00 and 1 tablet at 19:00", "en", 4, 2],
  ["On day 2 take 2 tablets at 8 am", "en", 2, 2],
  ["On day 1 take 2 tablets daily", "en", 1, 2]
] as const)("bounds every selected occurrence inside its treatment day in %s", (source, locale, day, total) => {
  const parsed = parseSig(source, { locale });
  for (const text of [parsed.shortText, parsed.longText]) expect(text).toContain(String(day));
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 10 });
    expect(due).toHaveLength(day === 4 ? 2 : 1);
    for (const event of due) expect(event.time.slice(0, 10)).toBe("2027-01-0" + day);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("Day " + day + ":");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("วันที่ " + day + ":");
  }
});

it("retains a whole bounded week after a one-week gap", () => {
  for (const dosage of views("On week 2 take 1 tablet daily")) {
    const q = { ...query, durationValue: 21, limit: 20 };
    const due = nextDueDosesDetailed(dosage, q);
    expect(due).toHaveLength(7);
    expect(due[0].time.slice(0, 10)).toBe("2027-01-08");
    expect(due[6].time.slice(0, 10)).toBe("2027-01-14");
    expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(7);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("Days 8–14");
  }
});

it("keeps a direct procedure's day index separate from dose quantity under an overt cadence", () => {
  for (const dosage of views("On day 4 rinse the mouth twice daily")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(nextDueDosesDetailed(dosage, query).map(due => due.time.slice(0, 10)))
      .toEqual(["2027-01-04", "2027-01-04"]);
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each([
  ["Day 4 onwards, take 1 tablet daily", "en", 4, 10],
  ["On day 4 and onward take 1 tablet daily", "en", 4, 10],
  ["From week 2 onward take 1 tablet daily", "en", 8, 10],
  ["วันที่ 4 เป็นต้นไป รับประทานครั้งละ 1 เม็ด วันละครั้ง", "th", 4, 10],
  ["Day 4 onward take 1 tablet daily for 3 days", "en", 4, 3],
  ["On day 4 take 1 tablet daily", "en", 4, 1]
] as const)("keeps an indexed onset distinct from its duration in %s", (source, locale, first, count) => {
  const parsed = parseSig(source, { locale });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const q = { ...query, durationValue: first + 9, limit: 12 };
    const due = nextDueDosesDetailed(dosage, q);
    expect(Number(due[0].time.slice(8, 10))).toBe(first);
    expect(due).toHaveLength(count === 10 ? 12 : count);
    expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(count);
  }
});

it.each([
  ["Week 1 take 1 tablet daily, week 2 take 2 tablets daily", ["09:00"], [1, 2]],
  ["Week 1 take 1 tablet daily; week 2 take 2 tablets daily", ["09:00"], [1, 2]],
  ["Week 1 take 1 tablet daily week 2 take 2 tablets daily", ["09:00"], [1, 2]],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง สัปดาห์ที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง", ["09:00"], [1, 2]],
  ["สัปดาห์ที่ 1 กินครึ่งเม็ดเวลา 07:00 และ 19:00 สัปดาห์ที่ 2 กิน 1 เม็ดเวลา 07:00 และ 19:00",
    ["07:00", "19:00"], [0.5, 1]]
] as const)("keeps each numbered week and its own clock times in %s", (source, clocks, amounts) => {
  const parsed = parseSig(source, undefined);
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.map(row => row.amounts?.[0].quantity?.value)))
      .toEqual([[amounts[0]], [amounts[1]]]);
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 40 });
    const expected: string[] = [];
    for (let day = 1; day <= 14; day++) {
      for (const clock of clocks) expected.push("2027-01-" + (day < 10 ? "0" : "") + day + "T" + clock + ":00+00:00");
    }
    expect(due.map(event => event.time)).toEqual(expected);
    for (const [durationValue, total] of [[4, 4], [7, 7], [8, 9], [14, 21], [21, 21]]) {
      expect(calculateTotalUnits({ ...query, durationValue, dosage }).totalUnits).toBe(total);
    }
  }
});

it("keeps an explicitly open final week anchored to day eight", () => {
  for (const view of views("Week 1 take 1 tablet daily, week 2 and onwards take 2 tablets daily")) {
    const dosage = JSON.parse(JSON.stringify(view));
    for (const [durationValue, total] of [[7, 7], [8, 9], [14, 21], [21, 35]]) {
      expect(calculateTotalUnits({ ...query, dosage, durationValue }).totalUnits).toBe(total);
    }
  }
});

it.each([
  "Day 1 take 1 tablet daily, day 2 take 2 tablets daily",
  "Day 1: take 1 tablet daily. Day 2: take 2 tablets daily",
  "Day 1 take 1 tablet daily day 2 take 2 tablets daily",
  "วันที่ 1 กิน 1 เม็ด วันละครั้ง วันที่ 2 กิน 2 เม็ด วันละครั้ง"
])("retains each numbered day as one separate bounded administration in %s", source => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(importCanonicalCourse(dosage).stages.map(stage =>
      stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    expect(nextDueDosesDetailed(dosage, query).map(event => event.time)).toEqual([
      "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, durationValue: 1, dosage }).totalUnits).toBe(1);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
  }
});

it("keeps the switch of frequency on day two and the final numbered day", () => {
  const source = "วันที่ 1 กิน 1 เม็ด วันละ 2 ครั้ง วันที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง วันที่ 3 กิน 3 เม็ด วันละ 1 ครั้ง";
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(importCanonicalCourse(dosage).stages.map(stage =>
      stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual([[1], [2], [3]]);
    expect(nextDueDosesDetailed(dosage, query).map(event => event.time.slice(8, 10))).toEqual(["01", "01", "02", "03"]);
    for (const [durationValue, total] of [[1, 2], [2, 4], [3, 7], [4, 7]]) {
      expect(calculateTotalUnits({ ...query, dosage, durationValue }).totalUnits).toBe(total);
    }
  }
});

it.each([
  ["Day 1 take 1 tablet daily day 2 take 2 tablets daily day 3 take 3 tablets twice daily", [1, 2, 3], [1, 2, 3, 3], 9],
  ["Day 1 take 1 tablet daily day 2 take 2 tablets daily day 3 take 3 tablets daily day 4 take 4 tablets daily",
    [1, 2, 3, 4], [1, 2, 3, 4], 10],
  ["วันที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง วันที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง วันที่ 3 กิน 3 เม็ด วันละ 1 ครั้ง",
    [1, 2, 3], [1, 2, 3], 6]
] as const)("retains all independently timed administrations in %s", (source, amounts, days, total) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(importCanonicalCourse(dosage).stages.map(stage =>
      stage.administrations.map(row => row.amounts?.[0].quantity?.value))).toEqual(amounts.map(amount => [amount]));
    expect(nextDueDosesDetailed(dosage, query).map(event => Number(event.time.slice(8, 10)))).toEqual(days);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
  }
});

it.each([
  ["Week 1 take 1 tablet daily for 1 week week 2 take 2 tablets daily", [1, 2, 3, 4, 5, 6], 4, 7, 9, 21, 21],
  ["Week 1 take 1 tablet daily for 1 week week 2 take 2 tablets daily for 2 days", [1, 2, 3, 4, 5, 6], 4, 7, 9, 11, 11],
  ["Week 1 take 1 tablet daily for 3 days week 2 take 2 tablets daily for 1 week", [1, 2, 3, 8, 9, 10], 3, 3, 5, 17, 17],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 1 สัปดาห์ สัปดาห์ที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง",
    [1, 2, 3, 4, 5, 6], 4, 7, 9, 21, 21],
  ["Week 1 take 1 tablet daily for 3 days week 2 take 2 tablets daily", [1, 2, 3, 8, 9, 10], 3, 3, 5, 17, 17],
  ["Week 1 take 1 tablet daily week 2 take 2 tablets daily for 3 days", [1, 2, 3, 4, 5, 6], 4, 7, 9, 13, 13],
  ["Week 1 take 1 tablet daily week 2 take 2 tablets daily for 3 days week 3 take 1 tablet daily",
    [1, 2, 3, 4, 5, 6], 4, 7, 9, 13, 20],
  ["Week 1 take 1 tablet daily for 3 days week 2 take 2 tablets daily for 3 days week 3 take 1 tablet daily",
    [1, 2, 3, 8, 9, 10], 3, 3, 5, 9, 16],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 3 วัน สัปดาห์ที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง",
    [1, 2, 3, 8, 9, 10], 3, 3, 5, 17, 17],
  ["Week 1 take 1 tablet daily for 3 days then week 2 take 2 tablets daily", [1, 2, 3, 8, 9, 10], 3, 3, 5, 17, 17],
  ["Week 1 take 1 tablet daily for 3 days, week 2 take 2 tablets daily for 2 days", [1, 2, 3, 8, 9], 3, 3, 5, 7, 7],
  ["Week 1 take 1 tablet daily for 2 days then week 2 take 2 tablets daily", [1, 2, 8, 9, 10, 11], 2, 2, 4, 16, 16],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 3 วัน แล้วสัปดาห์ที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง",
    [1, 2, 3, 8, 9, 10], 3, 3, 5, 17, 17],
  ["Week 1 take 1 tablet daily for 3 days then week 2 take 2 tablets daily for 3 days then week 3 take 1 tablet daily",
    [1, 2, 3, 8, 9, 10], 3, 3, 5, 9, 16]
] as const)("retains the calendar gap between labelled weeks in %s", (source, days, four, seven, eight, fourteen, twentyOne) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(nextDueDosesDetailed(dosage, query).map(event => Number(event.time.slice(8, 10)))).toEqual(days);
    for (const [durationValue, total] of [[4, four], [7, seven], [8, eight], [14, fourteen], [21, twentyOne]]) {
      expect(calculateTotalUnits({ ...query, dosage, durationValue }).totalUnits).toBe(total);
    }
  }
});

it.each([
  "Week 1 take 1 tablet daily for 2 to 3 days week 2 take 2 tablets daily",
  "สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เป็นเวลา 2-3 วัน สัปดาห์ที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง"
])("retains a range wholly within the first week in %s", source => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("2 to 3 days");
    expect(label).toContain("Days 8–14");
    const days = nextDueDosesDetailed(dosage, query).map(event => Number(event.time.slice(8, 10)));
    expect(days.filter(day => day > 3)[0]).toBe(8);
    const units = (durationValue: number) => calculateTotalUnits({ ...query, dosage, durationValue }).totalUnits;
    expect(units(7)).toBe(units(3));
    expect(units(8)).toBe(units(7) + 2);
  }
});

it.each([
  ["Week 1 take 1 tablet at 08:00 for 2 days week 2 take 2 tablets at 19:00", "08:00", "19:00", false],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด เวลา 08:00 เป็นเวลา 2 วัน สัปดาห์ที่ 2 กิน 2 เม็ด เวลา 19:00", "08:00", "19:00", false],
  ["Week 1 take 1 tablet at 08:00 for 2 days week 2 take 2 tablets daily", "08:00", "09:00", false],
  ["Week 1 take 1 tablet at 08:00 as needed for pain for 2 days week 2 take 2 tablets at 19:00", "08:00", "19:00", true],
  ["สัปดาห์ที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เมื่อปวด เป็นเวลา 2 วัน สัปดาห์ที่ 2 กิน 2 เม็ด เวลา 19:00", "09:00", "19:00", true]
] as const)("keeps times and indications within their numbered week in %s", (source, first, second, pain) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(event => event.time.slice(8, 16))).toEqual([
      `01T${first}`, `02T${first}`, `08T${second}`, `09T${second}`, `10T${second}`, `11T${second}`
    ]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 21 }).totalUnits).toBe(16);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    const parts = en.split("Days 8–14");
    expect(parts).toHaveLength(2);
    expect(parts[0].includes("as needed for pain")).toBe(pain);
    expect(parts[1]).not.toContain("as needed");
    expect(parts[1]).not.toContain("8:00 am");
    expect(th).toContain("วันที่ 8–14");
    expect(th.includes("เมื่อปวด")).toBe(pain);
  }
});

it.each([
  ["Week 1 take 1 tablet at 08:00 week 2 take 2 tablets daily",
    ["01T08:00", "07T08:00", "08T09:00", "14T09:00"], 21],
  ["Week 1 take 1 tablet at 08:00 and 14:00 week 2 take 2 tablets daily",
    ["01T08:00", "07T14:00", "08T09:00", "14T09:00"], 28],
  ["Week 1 take 1 tablet at 08:00 for 2 days week 2 take 2 tablets at 19:00 week 3 take 3 tablets daily",
    ["01T08:00", "02T08:00", "08T19:00", "14T19:00", "15T09:00", "21T09:00"], 37],
  ["Day 1 take 1 tablet at 08:00 day 2 take 2 tablets daily if fever", ["01T08:00", "02T09:00"], 3],
  ["Day 1 take 1 tablet at 08:00 day 2 take 2 tablets at the same time", ["01T08:00", "02T08:00"], 3],
  ["วันที่ 1 กิน 1 เม็ด วันละ 1 ครั้ง เวลา 08:00 วันที่ 2 กิน 2 เม็ด วันละ 1 ครั้ง", ["01T08:00", "02T09:00"], 3]
] as const)("opens the next numbered period after a complete clock in %s", (source, boundaries, total) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const events = nextDueDosesDetailed(dosage, { ...query, limit: 32 });
    const times = events.map(event => event.time.slice(8, 16));
    for (const point of boundaries) expect(times).toContain(point);
    expect(times[times.length - 1]).toBe(boundaries[boundaries.length - 1]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 28 }).totalUnits).toBe(total);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    if (source.includes("if fever")) {
      expect(en.indexOf("as needed for fever")).toBeGreaterThan(en.indexOf("take 2 tablets"));
      expect(th.indexOf("เมื่อมีไข้")).toBeGreaterThan(th.indexOf("2 เม็ด"));
    }
    expect(en).not.toContain("at the same time");
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 tablets twice daily for the second week PRN",
    "Take 2 tablets now, repeat 3 tablets twice daily for week 3 PRN",
    ["for the second week", "for week 3"]],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง เฉพาะสัปดาห์ที่ 2 PRN",
    "กิน 2 เม็ดทันที, กินซ้ำ 3 เม็ด วันละ 2 ครั้ง เฉพาะสัปดาห์ที่ 3 PRN",
    ["เฉพาะสัปดาห์ที่ 2", "เฉพาะสัปดาห์ที่ 3"]]
] as const)("keeps authored indexed PRN local through a separate immediate regimen: %s", (first, second, periods) => {
  const window = { ...query, durationValue: 21, limit: 24 };
  for (const ending of ["", "."]) for (const dosage of views(first + ". " + second + ending)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    for (const [index, row] of members.entries()) {
      expect(row.asNeeded).toBeFalsy();
      expect(row.unresolvedFollowUpDose).toBe(true);
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = row.syntax?.instructionGraph?.actions[0]?.args;
      expect(args?.slice(-3)).toMatchObject([
        { role: "time", coding: { code: "BID" } },
        { role: "duration", text: periods[index], relation: "for", quantity: { value: 1, unit: "wk" } },
        { role: "manner", text: "PRN" }
      ]);
    }
    expect(nextDueDosesDetailed(dosage, window).map(d => [d.time, d.asNeeded]))
      .toEqual([["2027-01-01T00:00:00+00:00", false], ["2027-01-01T00:00:00+00:00", false]]);
    expect(() => calculateTotalUnits({ ...window, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
