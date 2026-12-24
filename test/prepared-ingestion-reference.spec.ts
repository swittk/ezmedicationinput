import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const mixed = "Mix 1 packet with 10 mL. of water, then drink";
const packet = mixed + " it";
const dissolved = "Dissolve 1 tablet in water then drink";
const tablet = dissolved + " it";
const uses = [[packet, "packet", "mix"], [tablet, "tab", "dissolve"]] as const;

const timedUses = [[packet, "packet", "mix"], [tablet, "tab", "dissolve"], [mixed, "packet", "mix"], [dissolved, "tab", "dissolve"]] as const;

function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)].map(d => JSON.parse(JSON.stringify(d)));
}

it.each(uses)("keeps the preparation as the source of the dose in %s", (lead, unit, method) => {
  const text = lead + " each morning and evening.";
  expect(parseSig(text).meta.leftoverText).toBeFalsy();
  for (const input of forms(text)) {
    const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0], actions = member.syntax?.instructionGraph?.actions;
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit } }]);
    expect(actions?.map(a => a.predicate.lemma)).toEqual([method, "drink"]);
    if (unit === "packet") expect(actions?.[0].args).toContainEqual(expect.objectContaining({
      quantity: expect.objectContaining({ value: 10, unit: "mL" })
    }));
    expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00", "2027-01-05T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14, unit });
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toContain("drink it daily in the morning and in the evening");
    const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    for (const part of ["ดื่มยานี้", "ทุกวัน", "ตอนเช้า", "ตอนเย็น"]) expect(thai).toContain(part);
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it.each(timedUses)("retains the actual course bound for %s", (lead, unit) => {
  for (const input of forms(lead + " each morning and evening for 5 days.")) {
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 10, unit });
    expect(nextDueDoses(input, { ...query, limit: 11 })).toHaveLength(10);
  }
});

it.each(timedUses)("keeps both alternative positions separate for %s", (lead, unit) => {
  for (const input of forms(lead + " each morning or evening.")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const [i, hour] of ["08", "18"].entries()) {
      const choice = members[i].choice!;
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(input, { ...selected, limit: 1 })).toEqual(["2027-01-04T" + hour + ":00:00+00:00"]);
      expect(calculateTotalUnits({ ...selected, dosage: input })).toMatchObject({ totalUnits: 7, unit });
    }
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split("morning")).toHaveLength(2);
    expect(label.split("evening")).toHaveLength(2);
  }
});

it("binds the consuming Time to its own branch when both positions repeat the determiner", () => {
  for (const input of forms(dissolved + " every morning or every evening.")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    // The branch's administered product owns its event. A formatter need
    // not duplicate the same English word as a second argument of Drink.
    expect(()=>calculateTotalUnits({...query,dosage:input})).toThrow();
    for(const [i,row] of members.entries()){
      const graph=row.syntax?.instructionGraph,choice=row.choice!;
      expect(row.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
      expect(row.method?.coding?.some(c=>c.code==="738995006")).toBe(true);
      const ordered=graph?.relations?.some(r=>r.kind==="then"&&graph.actions[r.fromActionIndex]?.predicate.lemma==="dissolve"&&graph.actions[r.toActionIndex]?.predicate.lemma==="drink");
      expect(ordered).toBe(true);
      const selected={...query,alternativeChoices:{[choice.groupId]:choice.branchId}};
      expect(nextDueDoses(input,{...selected,limit:1})[0].slice(11,16)).toBe(i?"18:00":"08:00");
      expect(calculateTotalUnits({...selected,dosage:input})).toMatchObject({totalUnits:7,unit:"tab"});
    }
  }
  for (const input of forms(packet + " each morning and each evening.")) {
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14, unit: "packet" });
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("drink it daily in the morning and in the evening");
  }
});

it("applies the prepared quantity at all three listed positions before the course ends", () => {
  for (const input of forms(mixed + " each morning, afternoon, and evening for 5 days.")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "AFT", "EVE"]);
    const eventClock = { ...query.eventClock, AFT: "14:00" };
    expect(calculateTotalUnits({ ...query, eventClock, dosage: input })).toMatchObject({ totalUnits: 15, unit: "packet" });
  }
});

it.each([
  tablet + " each morning or noon or evening.",
  dissolved + " each morning, noon, or evening."
])("keeps a recurring choice of three times on one prepared tablet in %s", source => {
  for (const input of forms(source)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["NOON"], ["EVE"]]);
    expect(new Set(members.map(m => m.choice?.groupId)).size).toBe(1);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    for (const [i, hour] of ["08", "12", "18"].entries()) {
      const choice = members[i].choice!;
      const selected = { ...query, eventClock: { ...query.eventClock, NOON: "12:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(input, { ...selected, limit: 1 })).toEqual(["2027-01-04T" + hour + ":00:00+00:00"]);
      expect(calculateTotalUnits({ ...selected, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});

it("retains the prepared quantity on named times without asserting a daily period", () => {
  for (const input of forms("Mix 1 packet with water, then drink it in the morning and evening.")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "packet" } }]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(rows[0].schedule?.recurrence?.period).toBeUndefined();
  }
  for (const input of forms(tablet + " in the morning or evening.")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const row of rows) {
      expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(row.schedule?.recurrence?.period).toBeUndefined();
    }
  }
});

it.each(["Drink it each morning and evening.", "Do not mix 1 packet with water then drink it each morning and evening.",
  "Mix 1 packet with 10 mL of water or drink it each morning and evening."])(
  "does not infer a measured preparation in %s", source => {
    for (const input of forms(source)) {
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow();
    }
  });
