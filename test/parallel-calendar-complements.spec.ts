import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const base = "Take 2 tablets on Tuesday or Saturday and take 3 tablets ";

it("keeps the final measured dose editable when its parallel calendar is unfinished", () => {
  for (const tail of ["on", "on zorbday."]) {
    const source = base + tail, p = parseSig(source, { locale: "en" });
    const unresolved = tail === "on" ? tail : "on zorbday";
    expect(p.meta.leftoverText).toBe(unresolved);
    expect(p.warnings.some(w => w.indexOf("Unresolved calendar") >= 0)).toBe(true);
    expect(p.fhir[2].text).toBe("take 3 tablets " + tail);
    expect(p.fhirNext.renderedInstruction).toBe(source);
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([2, 2, 3]);
      expect(rows.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["tue"], ["sat"], undefined]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[2].choice).toBeUndefined();
      expect(rows[2].target).toBeUndefined();
    }
  }
});

it("retains a complete later weekday and respects a registered recipient", () => {
  const calendar = parseSig(base + "on Friday.", { locale: "en" });
  expect(calendar.meta.leftoverText).toBeFalsy();
  expect(calendar.fhir[2].timing?.repeat?.dayOfWeek).toEqual(["fri"]);
  const site = parseSig(base + "on zorbday.", { locale: "en",
    siteCodeMap: { zorbday: { text: "zorbday", coding: { system: "urn:example", code: "tgt" } } } });
  expect(site.meta.leftoverText).toBeFalsy();
  expect(site.fhir[2].site?.coding?.[0].code).toBe("tgt");
});

it("keeps one measured administration for repeated clocks on the same weekday", () => {
  const week = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 7, durationUnit: FhirPeriodUnit.Day
  };
  for (const [source, clocks] of [
    ["Take 1 tablet at 8 am on Monday and 8 pm on Monday and 10 pm on Monday.",
      ["08:00:00", "20:00:00", "22:00:00"]],
    ["Take 1 tablet on Monday at 8 am and on Monday at 2 pm and on Monday at 9 pm.",
      ["08:00:00", "14:00:00", "21:00:00"]],
    ["Take 1 tablet on Monday at 8 am and on Monday at 8 pm for 7 days.", ["08:00:00", "20:00:00"]]
  ] as const) {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toMatchObject({ clocks, dayOfWeek: ["mon"] });
      expect(rows[0].choice).toBeUndefined();
      expect(nextDueDoses(dosage, { ...week, limit: clocks.length }))
        .toEqual(clocks.map(t => "2027-01-04T" + t + "+00:00"));
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: clocks.length, unit: "tab" });
    }
  }
});

it("keeps a measured route separate from a body site across weekday alternatives", () => {
  const tail = " on Wednesday at 8 am or on Saturday at 11 am.";
  for (const [head, route, site] of [
    ["Take 1 tablet by mouth", "26643006", undefined],
    ["Instill 1 drop in the left eye", "54485002", "1290031003"]
  ] as const) {
    const p = parseSig(head + tail);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir).toHaveLength(2);
    for (const item of p.fhir) {
      expect(item.route?.coding?.[0]?.code).toBe(route);
      expect(item.site?.coding?.[0]?.code).toBe(site);
    }
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
      expect(rows[0].schedule?.recurrence).toMatchObject({ dayOfWeek: ["wed"], clocks: ["08:00:00"] });
      expect(rows[1].schedule?.recurrence).toMatchObject({ dayOfWeek: ["sat"], clocks: ["11:00:00"] });
    }
  }
});

it("keeps the selected weekdays of each alternate week without expanding a stated count", () => {
  const period = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 28, durationUnit: FhirPeriodUnit.Day
  };
  for (const [schedule, days] of [
    ["every other Monday", [4, 18]],
    ["every other Monday and Thursday", [4, 7, 18, 21]],
    ["every other Monday to Friday", [4, 5, 6, 7, 8, 18, 19, 20, 21, 22]],
    ["once every 2 weeks on Monday and Thursday", [4, 18]]
  ] as const) {
    const p = parseSig("Take 1 tablet " + schedule + " at 8 am.");
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir).toHaveLength(1);
    expect(p.fhir[0].timing?.repeat).toMatchObject({ period: 2, periodUnit: "wk", frequency: days.length / 2 });
    expect(p.fhir[0].additionalInstruction).toBeUndefined();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      expect(nextDueDoses(dosage, { ...period, limit: days.length })).toEqual(
        days.map(d => "2027-01-" + (d < 10 ? "0" : "") + d + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({ totalUnits: days.length, unit: "tab" });
    }
  }
});

it("leaves a following clock on the administration after a complete weekday exclusion", () => {
  for (const [excluded, days, total] of [
    ["Monday", ["tue", "wed", "thu", "fri", "sat", "sun"], 6],
    ["Monday and Thursday", ["tue", "wed", "fri", "sat", "sun"], 5]
  ] as const) {
    const p = parseSig("Take 1 tablet every day except " + excluded + " at 8 am.");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const entries = importCanonicalCourse(dosage).stages[0].administrations;
      expect(entries).toHaveLength(1);
      expect(entries[0].schedule?.recurrence).toMatchObject({ dayOfWeek: days, clocks: ["08:00:00"] });
      expect(calculateTotalUnits({ dosage, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: total, unit: "tab" });
    }
  }
});

it("keeps the calendar on the selected clock alternative and respects independent recipients", () => {
  const period = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: 2
  };
  for (const [schedule, clocks, dates, totals] of [
    ["every other Monday at 8 am or 8 pm or 9 pm", ["08", "20", "21"], [[4, 18], [4, 18], [4, 18]], [2, 2, 2]],
    ["every other Monday or Thursday at 8 am", ["08", "08"], [[4, 18], [7, 21]], [2, 2]],
    ["every other Monday and Friday at 8 am or 2 pm", ["08", "14"], [[4, 8], [4, 8]], [4, 4]],
    ["daily except Monday at 8 am or 8 pm", ["08", "20"], [[5, 6], [5, 6]], [24, 24]],
    ["daily at 8 am or 8 pm except Sunday", ["08", "20"], [[4, 5], [4, 5]], [24, 24]],
    ["daily at 8 am or at noon or at 9 pm except Sunday", ["08", "12", "21"], [[4, 5], [4, 5], [4, 5]], [24, 24, 24]],
    ["daily at 8 am except Friday or at 8 pm except Sunday", ["08", "20"], [[4, 5], [4, 5]], [24, 24]],
    ["every other Monday at 8 am or noon on Friday", ["08", "12"], [[4, 18], [8, 22]], [2, 2]],
    ["every other Monday at 8 am or at noon on Tuesday and Friday", ["08", "12"], [[4, 18], [5, 8]], [2, 4]],
    ["at 8 am on Wednesday or 8 pm on Friday and Sunday", ["08", "20"], [[6, 13], [8, 10]], [4, 8]],
    ["daily at 8 am except 2027-01-04 or 8 pm except 2027-01-05", ["08", "20"], [[5, 6], [4, 6]], [27, 27]],
    ["at 8 am except Monday or 8 pm except Tuesday", ["08", "20"], [[5, 6], [4, 6]], [24, 24]],
    ["daily except Monday at 8 am or take 2 tablets daily except Friday at 8 pm", ["08", "20"], [[5, 6], [4, 5]], [24, 48]],
    ["every other Monday at 8 am or every Tuesday at 7 pm", ["08", "19"], [[4, 18], [5, 12]], [2, 4]],
    ["every other Monday at 8 am or take 2 tablets on Thursday at 8 pm", ["08", "20"], [[4, 18], [7, 14]], [2, 8]]
  ] as const) {
    const p = parseSig("Take 1 tablet " + schedule + ".");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(clocks.length);
      expect(() => nextDueDoses(dosage, period)).toThrowError(
        expect.objectContaining({ code: "alternative-choice-required" }));
      for (let i = 0; i < rows.length; i++) {
        const choice = rows[i].choice!;
        const options = { ...period, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(dosage, options), schedule).toEqual(dates[i].map(day =>
          "2027-01-" + (day < 10 ? "0" : "") + day + "T" + clocks[i] + ":00:00+00:00"));
        expect(calculateTotalUnits({ dosage, ...options }), schedule)
          .toMatchObject({ totalUnits: totals[i], unit: "tab" });
      }
    }
  }
});

it("keeps the same weekday and interval on named and numeric clock alternatives", () => {
  const p = parseSig("Take 1 tablet every other Monday at 8 am or noon or 9 pm.");
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir).toHaveLength(3);
  expect(p.fhir[1].timing?.repeat?.when).toEqual(["NOON"]);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(3);
    for (let i = 0; i < rows.length; i++) {
      const choice = rows[i].choice!;
      const options = {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
        durationValue: 28, durationUnit: FhirPeriodUnit.Day,
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      const time = ["08", "12", "21"][i];
      expect(nextDueDoses(dosage, options)).toEqual([4, 18].map(day =>
        "2027-01-" + (day < 10 ? "0" : "") + day + "T" + time + ":00:00+00:00"));
      expect(calculateTotalUnits({ dosage, ...options })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }
});

it("keeps a weekday on its own alternative across an intervening unqualified clock", () => {
  const p = parseSig("Take 1 tablet at 8 am on Monday or 8 pm or at noon on Tuesday.");
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.map(d => d.timing?.repeat?.timeOfDay ?? d.timing?.repeat?.when))
    .toEqual([["08:00:00"], ["20:00:00"], ["NOON"]]);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(rows.map(d => d.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], undefined, ["tue"]]);
    expect(rows.map(d => d.amounts?.[0].quantity?.value)).toEqual([1, 1, 1]);
    expect(new Set(rows.map(d => d.choice!.groupId)).size).toBe(1);
    expect(new Set(rows.map(d => d.choice!.branchId)).size).toBe(3);
  }
});

it("applies the fronted calendar to each clock of the same measured administration", () => {
  const week = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 14
  };
  const p = parseSig("Take 1 tablet daily except Sunday at 8 am and at 8 pm.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const due = nextDueDoses(dosage, week);
    expect(due.slice(0, 2)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(due[11]).toBe("2027-01-09T20:00:00+00:00");
    expect(due[12]).toBe("2027-01-11T08:00:00+00:00");
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 12, unit: "tab" });
  }
  const local = parseSig("Take 1 tablet daily except Sunday at 8 am and at 8 pm on Friday.");
  expect(local.meta.leftoverText).toBeFalsy();
  for (const view of [local.meta.canonical.course!, local.fhir, local.fhirNext, toFhirR5Dosages(local.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const due = nextDueDoses(dosage, week);
    expect(due.slice(4, 7)).toEqual(["2027-01-08T08:00:00+00:00", "2027-01-08T20:00:00+00:00", "2027-01-09T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("counts every signed clock on each weekday of an alternate week", () => {
  const period = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 28, durationUnit: FhirPeriodUnit.Day
  };
  for (const [source, days, times] of [
    ["Take 1 tablet every other Monday and Thursday at 8 am and 8 pm.", [4, 7, 18, 21], ["08", "20"]],
    ["Take 1 tablet every other Monday and Friday at 8 am, 2 pm and 8 pm.", [4, 8, 18, 22], ["08", "14", "20"]]
  ] as const) {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir).toHaveLength(1);
    expect(p.fhir[0].timing?.repeat).toMatchObject({ period: 2, periodUnit: "wk", frequency: times.length * 2 });
    const expected = [];
    for (const day of days) for (const hour of times)
      expected.push("2027-01-" + (day < 10 ? "0" : "") + day + "T" + hour + ":00:00+00:00");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      expect(nextDueDoses(dosage, { ...period, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({ totalUnits: expected.length, unit: "tab" });
    }
  }
});

it("keeps the measured amount and shared calendar on each alternative event", () => {
  const query = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: 2
  };
  for (const [text, anchors, amounts, alternateWeeks] of [
    ["Take 1 tablet every other Monday before breakfast or lunch or dinner.", ["ACM", "ACD", "ACV"], [1, 1, 1], true],
    ["Take 1 tablet every other Monday morning or noon or evening.", ["MORN", "NOON", "EVE"], [1, 1, 1], true],
    ["Take 1 tablet before breakfast or take 2 tablets after dinner.", ["ACM", "PCV"], [1, 2], false],
    ["กิน 1 เม็ด หลังอาหารเช้าหรือกลางวันหรือเย็น", ["PCM", "PCD", "PCV"], [1, 1, 1], false]
  ] as const) {
    const parsed = parseSig(text);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual(anchors.map(v => [v]));
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
      expect(new Set(rows.map(row => row.choice!.groupId)).size).toBe(1);
      expect(new Set(rows.map(row => row.choice!.branchId)).size).toBe(rows.length);
      if (alternateWeeks) for (const row of rows) {
        expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 2, periodUnit: "wk", dayOfWeek: ["mon"] });
        const choice = row.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(dosage, selected).map(date => date.slice(0, 10))).toEqual(["2027-01-04", "2027-01-18"]);
        expect(calculateTotalUnits({ ...selected, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
      }
    }
  }
});
