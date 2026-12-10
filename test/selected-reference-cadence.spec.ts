import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const prefix = "Take 2 tablets once, then take 1 tablet ";
const anchor = "7 days after the first dose";
function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

// Imported repeats retain the original FHIR object as provenance.
function expectInitialOnly(recurrence: unknown) {
  const { provenance, ...meaning } = recurrence as Record<string, unknown>;
  expect(meaning).toEqual({ count: 1 });
  if (provenance) expect(provenance).toEqual({ count: 1 });
}

describe("selected reference cadence", () => {
  it("keeps the initial administration independent of the referenced recurrence in either order", () => {
    for (const [source, spelling, code, thai] of [
      [prefix + anchor + " twice daily", "twice daily", "BID", "วันละ 2 ครั้ง"],
      [prefix + anchor + " every 6 hours", "every 6 hours", "Q6H", "ทุก 6 ชั่วโมง"],
      [prefix + "daily " + anchor, "daily", "QD", "วันละครั้ง"],
      ["รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน วันละ 2 ครั้ง",
        "วันละ 2 ครั้ง", "BID", "วันละ 2 ครั้ง"]
    ]) for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      const dependent = actions.filter(action => action.args.some(arg =>
        arg.conceptId === "after-first-administration"));
      expect(dependent).toHaveLength(1);
      const args = dependent[0].args;
      expect(args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(args.filter(arg => arg.role === "time")).toHaveLength(2);
      const cadence = args.find(arg => arg.coding?.code === code)!;
      expect(source.slice(cadence.span!.start, cadence.span!.end)).toBe(spelling);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("7 วัน " + thai);
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 4, conditionSatisfied: true })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps nonstandard intervals measurable without inventing a timing code", () => {
    for (const [wording, quantity, th] of [
      ["every 5 hours", { value: 5, unit: "h" }, "ทุก 5 ชั่วโมง"],
      ["every 5-7 hours", { range: { low: 5, high: 7 }, unit: "h" }, "ทุก 5-7 ชั่วโมง"]
    ] as const) for (const input of forms(prefix + anchor + " " + wording)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const time = initial.syntax!.instructionGraph!.actions[0].args.find(arg => arg.text === wording)!;
      expect(time.role).toBe("time");
      expect(time.quantity).toEqual(quantity);
      expect(time.coding).toBeUndefined();
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });

  it("keeps the complete local course before an independent Stop", () => {
    for (const input of forms(prefix + anchor + " twice daily for 3 days, then stop")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "stop"]);
      expect(actions[0].args.find(arg => arg.role === "duration")?.quantity).toEqual({ value: 3, unit: "d" });
      expect(actions[0].args.find(arg => arg.coding?.code === "BID")?.text).toBe("twice daily");
      expect(actions[1].args).toEqual([]);
    }
  });

  it("keeps both clock daughters local and a later independent administration separate", () => {
    for (const input of forms(prefix + anchor + " twice daily at 08:00 and 20:00")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const args = initial.syntax!.instructionGraph!.actions[0].args;
      expect(args.filter(arg => arg.text === "08:00" || arg.text === "20:00").map(arg => arg.normalized))
        .toEqual(["08:00:00", "20:00:00"]);
    }
    const source = prefix + anchor + " twice daily; then take 2 tablets daily for 5 days";
    for (const input of forms(source)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const initial = stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const cadence = initial.syntax!.instructionGraph!.actions[0].args.find(arg => arg.coding?.code === "BID")!;
      expect(source.slice(cadence.span!.start, cadence.span!.end)).toBe("twice daily");
      const last = stages[1].administrations[0];
      expect(last.schedule?.recurrence?.frequency).toBe(1);
      expect(last.schedule?.recurrence?.courseLength?.value).toBe(5);
    }
  });

  it("does not project the referenced three-day duration onto the initial administration", () => {
    for (const tail of ["for 3 days after the first dose at least 1 week",
      "daily at least 1 week after the first dose for 3 days"]) for (const input of forms(prefix + tail)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expectInitialOnly(members[0].schedule?.recurrence);
      const args = members[0].syntax!.instructionGraph!.actions[0].args;
      expect(args.find(arg => arg.conceptId === "after-first-administration")?.quantity)
        .toEqual({ value: 1, unit: "wk", comparator: ">=" });
      expect(args.find(arg => arg.role === "duration")?.quantity).toEqual({ value: 3, unit: "d" });
    }
  });
  it("distinguishes nonstandard counts and complete PRN reasons from unknown wording", () => {
    for (const [tail, thai] of [
      ["five times daily", "วันละ 5 ครั้ง"],
      ["twice weekly", "สัปดาห์ละ 2 ครั้ง"],
      ["2-3 times daily", "วันละ 2-3 ครั้ง"],
      ["twice daily as needed", "เมื่อจำเป็น"],
      ["twice daily as needed for pain", "เมื่อปวด"],
      ["twice daily as needed for zorb", "as needed for zorb"]
    ]) for (const input of forms(prefix + anchor + " " + tail)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.asNeeded).not.toBe(true);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.indexOf(thai)).toBeGreaterThan(th.indexOf("หลังครั้งแรก"));
      expect(th).toContain("หลังครั้งแรก");
    }
  });
});

describe("selected reference PRN", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  it.each([
    ["as needed for pain", "as needed for pain", ""],
    ["PRN pain for 3 days", "PRN pain", "3 วัน"],
    ["for 3 days as needed for pain", "as needed for pain", "3 วัน"],
    ["every morning as needed for pain", "as needed for pain", "ทุกเช้า"],
    ["on Monday at 08:00 as needed for pain", "as needed for pain", "วันจันทร์"],
    ["with water as needed for pain", "as needed for pain", "น้ำ"]
  ])("keeps the entire indicated reason with its own follow-up, %s", (tail, wording, qualifier) => {
    const source = prefix + anchor + " " + tail + ".";
    const native = parseClauseSign(source).synsem;
    const reference = native.valence.instructionReferences![0];
    expect(native.valence.instructionActions!.some(frame => frame === reference.frame)).toBe(true);
    expect(reference.frame.args.some(arg => arg === reference.argument)).toBe(true);
    expect(reference.frame.sourceText).toContain(tail);
    if (tail.includes("08:00")) {
      expect(native.valence.temporal?.clocks?.[0].owner).toBe(reference.frame);
      expect(native.valence.temporal?.clocks?.[0].selectedScope).toBe("procedure");
    }
    if (tail.startsWith("every") || tail.startsWith("with")) {
      const event = native.cont.eventSelections![0];
      expect(event.owner).toBe(reference.frame);
      expect(event.instruction?.frames?.[0].sourceText).toBe(tail.slice(0, tail.indexOf(wording)).trim());
    }
    for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.asNeeded).not.toBe(true);
      expect(initial.predicate).toBeUndefined();
      const followUp = initial.syntax!.instructionGraph!.actions.find(action =>
        action.args.some(arg => arg.conceptId === "after-first-administration"))!;
      const reasons = followUp.args.filter(arg => arg.role === "manner");
      expect(reasons).toHaveLength(1);
      const reason = reasons[0];
      expect(source.slice(reason.span!.start, reason.span!.end)).toBe(wording);
      expect(reason.components).toMatchObject([{ text: "pain", coding: { code: "22253000" } }]);
      if (tail.includes("3 days")) expect(followUp.args.find(arg => arg.role === "duration")?.quantity)
        .toEqual({ value: 3, unit: "d" });
      if (tail.includes("08:00")) expect(followUp.args.filter(arg => arg.role === "time" && !arg.quantity)
        .map(arg => arg.normalized)).toEqual(["mon", "08:00:00"]);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("เมื่อปวด")).toHaveLength(2);
      expect(th.indexOf("เมื่อปวด")).toBeGreaterThan(th.indexOf("หลังครั้งแรก"));
      if (qualifier) expect(th).toContain(qualifier);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "timing-required", message: expect.stringContaining("relative follow-up dose") }));
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each(["PRN pain or nausea", "as needed for my usual symptoms"])("preserves the complete reason in %s", wording => {
    for (const input of forms(prefix + anchor + " " + wording + ".")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expect(initial.asNeeded).not.toBe(true);
      const reason = initial.syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === "manner");
      expect(reason?.text).toBe(wording);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(wording);
    }
  });

  it("keeps the next administration separate and blocks its unresolved start", () => {
    for (const input of forms(prefix + anchor + " as needed for nausea, then take 1 tablet once.")) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const member of members) {
        expectInitialOnly(member.schedule?.recurrence);
        expect(member.asNeeded).not.toBe(true);
      }
      expect(members[0].syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === "manner")?.text)
        .toBe("as needed for nausea");
      expect(() => nextDueDoses(input, query)).toThrowError(/dependent treatment stage/u);
    }
  });

  it("scopes a disjunction to the follow-up before an independent Stop", () => {
    const source = "Take 3 capsules once, then take 2 capsules 6 days after the first dose PRN pain or nausea, then stop.";
    for (const input of forms(source)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.asNeeded).not.toBe(true);
      const actions = initial.syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "stop"]);
      const manner = actions[0].args.find(arg => arg.role === "manner")!;
      expect(manner.text).toBe("PRN pain or nausea");
      expect(manner.components?.map(component => component.text)).toEqual(["pain", "nausea"]);
      expect(actions[1].args).toEqual([]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    }
  });
});

describe("selected reference Event and Clock", () => {
  it.each([
    ["each morning at 08:00", "MORN", "08:00", "ทุกเช้า", false],
    ["every night at 20:00", "NIGHT", "20:00", "ทุกคืน", false],
    ["for 3 days every night at 21:00", "NIGHT", "21:00", "ทุกคืน", true],
    ["each evening at 20:45 for 3 days", "EVE", "20:45", "ทุกเย็น", true],
    ["ทุกเช้า เวลา 09:00 นาน 3 วัน", "MORN", "09:00", "ทุกเช้า", true],
    ["every morning at 08:00 as needed for pain", "MORN", "08:00", "ทุกเช้า", false]
  ] as const)("keeps one timed Event on the selected follow-up, %s", (tail, code, time, label, bounded) => {
    const source = tail.startsWith("ทุก")
      ? "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน " + tail
      : prefix + anchor + " " + tail + ".";
    const native = parseClauseSign(source).synsem;
    const owner = native.valence.instructionReferences![0].frame;
    const clock = native.valence.temporal!.clocks![0];
    expect(clock.owner).toBe(owner);
    expect(clock.selectedScope).toBe("procedure");
    expect(owner.args.some(arg => arg === clock.arguments![0])).toBe(true);
    const event = owner.args.find(arg => arg.normalized === code)!;
    expect(event.authoredPhrase).toBe(true);
    expect(native.cont.eventSelections?.some(value => value.owner === owner && value.arguments?.[0] === event) ||
      native.valence.temporal?.constraints?.some(value => value.owner === owner && value.argument === event)).toBe(true);
    for (const input of forms(source)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.asNeeded).not.toBe(true);
      const args = initial.syntax!.instructionGraph!.actions[0].args;
      const times = args.filter(arg => arg.role === "time" && !arg.quantity);
      expect(times.map(arg => arg.normalized)).toEqual([code, time + ":00"]);
      for (const arg of times) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      if (bounded) expect(args.find(arg => arg.role === "duration")?.quantity).toEqual({ value: 3, unit: "d" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(th.split(time)).toHaveLength(2);
      expect(th).toContain(label);
      expect(th.indexOf(time)).toBeGreaterThan(th.indexOf(label));
      expect(th.slice(th.indexOf(label), th.indexOf(time))).not.toContain("และ");
      expect(en.split(time)).toHaveLength(2);
      expect(en).not.toMatch(/and at /u);
      if (tail.includes("pain")) expect(th).toContain("เมื่อปวด");
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("retains parallel clocks but keeps a choice unexpanded", () => {
    for (const input of forms(prefix + anchor + " every morning at 08:00 and 09:00.")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const args = initial.syntax!.instructionGraph!.actions[0].args;
      expect(args.filter(arg => arg.role === "time" && !arg.quantity).map(arg => arg.normalized))
        .toEqual(["MORN", "08:00:00", "09:00:00"]);
    }
    const choice = "each night at 21:00 or 22:00";
    for (const input of forms(prefix + anchor + " " + choice + ".")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const args = initial.syntax!.instructionGraph!.actions[0].args;
      expect(args.some(arg => arg.text.includes(choice))).toBe(true);
      expect(args.some(arg => arg.normalized === "21:00:00" || arg.normalized === "22:00:00")).toBe(false);
    }
  });
});

describe("selected reference sites", () => {
  const eye = "Instill 2 drops once, then instill 1 drop " + anchor + " ";
  const gel = "Apply 2 g once, then apply 1 g " + anchor + " ";
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  it.each([
    [eye + "in the left eye at bedtime", "left eye", "1290031003", "ตาซ้าย", "ก่อนนอน", "bedtime"],
    [eye + "in both eyes after breakfast", "both eyes", "40638003", "ตาทั้งสองข้าง", "หลังอาหารเช้า", "breakfast"],
    [eye + "in the left eye before breakfast", "left eye", "1290031003", "ตาซ้าย", "ก่อนอาหารเช้า", "breakfast"],
    [eye + "in the left eye every morning", "left eye", "1290031003", "ตาซ้าย", "ทุกเช้า", "every morning"],
    [eye + "in the left eye at 08:00", "left eye", "1290031003", "ตาซ้าย", "08:00", "08:00"],
    [gel + "on the left knee at 20:00 for 2 days", "left knee", "82169009", "เข่าซ้าย", "20:00", "20:00"],
    [eye + "for 3 days in the left eye", "left eye", "1290031003", "ตาซ้าย", "3 วัน", ""],
    ["หยอด 2 หยดครั้งเดียว แล้วหยอด 1 หยด หลังครั้งแรก 7 วัน ที่ตาซ้าย", "ตาซ้าย", "1290031003", "ตาซ้าย", "7 วัน", ""]
  ] as const)("selects independent local Site and Time daughters in %s", (source, text, code, th, label, time) => {
    const native = parseClauseSign(source).synsem;
    const owner = native.valence.instructionReferences![0].frame;
    expect(native.valence.site?.actionOwner).toBe(owner);
    expect(native.valence.site?.attachmentClass).toBe("procedure");
    if (time) {
      const local = owner.args.find(value => value.role === "time" && value.text === time);
      expect(local).toBeDefined();
      expect(native.cont.eventSelections?.some(event => event.owner === owner && event.arguments?.[0] === local) ||
        native.valence.temporal?.clocks?.some(clock => clock.owner === owner &&
          clock.selectedScope === "procedure" && clock.arguments?.[0] === local)).toBe(true);
    }
    for (const input of forms(source)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.target).toBeUndefined();
      expect(initial.targetCount).toBeUndefined();
      const actions = initial.syntax!.instructionGraph!.actions;
      const args = actions.find(action => action.args.some(arg => arg.conceptId === "after-first-administration"))!.args;
      const sites = args.filter(arg => arg.role === "site");
      expect(sites).toHaveLength(1);
      const site = sites[0];
      expect(source.slice(site.span!.start, site.span!.end)).toBe(text);
      expect(site.coding?.code).toBe(code);
      if (text === "both eyes") expect(site.administrationTargetCount).toBe(2);
      if (time) expect(args.some(arg => arg.role === "time" && arg.text === time)).toBe(true);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.split(th)).toHaveLength(2);
      expect(thai).toContain(label);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps the initial occurrence count separate from a weekday and clock", () => {
    for (const input of forms(gel + "on Monday at 20:00")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].args.some(arg => arg.normalized === "20:00:00")).toBe(true);
      expect(actions[0].args.some(arg => arg.normalized === "mon")).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    }
  });

  it("keeps the earlier target distinct even when both eyes occur in the sentence", () => {
    const source = "Instill 2 drops in the right eye once, then instill 1 drop " + anchor + " in the left eye";
    for (const input of forms(source)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expect(initial.target?.text).toBe("right eye");
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      expect(actions[0].args.find(arg => arg.role === "site")?.text).toBe("left eye");
    }
  });

  it("retains a later independent course while blocking its unresolved start", () => {
    for (const input of forms(eye + "in the left eye at bedtime, then instill 2 drops in the right eye daily")) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].target).toBeUndefined();
      expect(members[1].target?.text).toBe("right eye");
      expect(members[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(() => nextDueDoses(input, query)).toThrowError(/dependent treatment stage/u);
    }
  });
});
