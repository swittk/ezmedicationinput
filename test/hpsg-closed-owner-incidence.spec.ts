import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { closedOwnerIncidence, sharesDisjointScope, signedBranchScopeFrontier, signedPrefixSpanFrontier } from "../src/hpsg/signed-dependency-domain";

it("distinguishes repeated views from two independently selected owners", () => {
  const a = {}, b = {}, unrelated = {};
  type Member = { owner: object; nested?: boolean };
  const incidence = closedOwnerIncidence<Member, { origin: object }, object>(
    new Set([a, b]), member => member.origin, member => member.owner, member => !!member.nested
  );
  expect(incidence.admits(undefined, [{ origin: a }, { origin: a }, { origin: unrelated }])).toBe(true);
  expect(incidence.admits(undefined, [{ origin: a }, { origin: b }])).toBe(false);
  expect(incidence.admits({ owner: a, nested: true }, [{ origin: a }])).toBe(false);
  expect(incidence.admits({ owner: unrelated, nested: true }, [{ origin: unrelated }])).toBe(true);
  expect(incidence.covers([{ owner: a }, { owner: a }, { owner: unrelated }])).toBe(false);
  expect(incidence.covers([{ owner: a }, { owner: b, nested: true }])).toBe(false);
  expect(incidence.covers([{ owner: a }, { owner: b }])).toBe(true);
});

it("retains every signed application, authored flat branches, and independent support times", () => {
  const input = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use and apply to the wound and apply to the scalp and apply to the arm and apply to the face and apply to the lips or apply to the hand or apply to the cheek or apply to the back after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  const selected = members.filter(member => member.choice);
  expect(selected).toHaveLength(8);
  expect(new Set(selected.map(member => member.choice!.groupId)).size).toBe(1);
  expect(new Set(selected.slice(0, 5).map(member => member.choice!.branchId)).size).toBe(1);
  expect(new Set(selected.map(member => member.choice!.branchId)).size).toBe(4);
  expect(selected.every(member => !member.choice?.nested)).toBe(true);
  const timed = members.filter(member => member.schedule?.recurrence?.anchors?.length);
  expect(timed).toHaveLength(1);
  expect(timed[0].choice).toBeUndefined();
  expect(timed[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
  expect(parsed.longText).toContain("Do not douche the vagina");
});

it("requires two complete independent ports for an interior restriction", () => {
  const spans = [{ start: 3, end: 4 }, { start: 5, end: 7 }, { start: 8, end: 9 }];
  const admits = signedPrefixSpanFrontier(12, 3, 10, spans)!;
  expect(admits(3, 12)).toBe(true); // anchored prefix
  expect(admits(4, 8)).toBe(true); // one complete port
  expect(admits(4, 9)).toBe(false); // two complete interior ports
  expect(admits(6, 9)).toBe(true); // first source is only partly contained
  expect(admits(10, 12)).toBe(true); // external observer
  expect(signedPrefixSpanFrontier(12, 3, 10, [...spans, { start: 6, end: 9 }])).toBeUndefined();
});

it("keeps the marked right branch and its body inside the same source frontier", () => {
  const local = signedBranchScopeFrontier([{ start: 2, end: 3 }, { start: 6, end: 7 }], 11)!;
  expect(local(2, 6)).toBe(true);
  expect(local(3, 6)).toBe(true);
  expect(local(3, 7)).toBe(false);
  expect(local(7, 11)).toBe(true);
  expect(local(8, 11)).toBe(false);
});

it.each([
  { links: ["or", "or", "and", "and", "and"], groups: [1, 1, 4] },
  { links: ["and", "or", "and", "or", "and"], groups: [2, 2, 2] }
])("preserves independently authored recipients inside each actual alternative", ({ links, groups }) => {
  const sites = ["wound", "scalp", "arm", "face", "hand", "back"];
  let input = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use and apply to the " + sites[0];
  for (let i = 1; i < sites.length; i++) input += " " + links[i - 1] + " apply to the " + sites[i];
  input += " after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  for (const record of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const roundtrip = importCanonicalCourse(JSON.parse(JSON.stringify(record)));
    const members = roundtrip.stages.flatMap(stage => stage.administrations);
    const choices = members.filter(member => member.choice);
    expect(choices.map(member => member.target?.text)).toEqual(sites);
    const size = new Map<string, number>();
    for (const member of choices) {
      const branch = member.choice!.branchId;
      size.set(branch, (size.get(branch) ?? 0) + 1);
    }
    expect([...size.values()]).toEqual(groups);
    expect(members[members.length - 1].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
  }
  expect(parsed.longText).toContain("Do not douche the vagina");
});

it("closes the same signed preparation and site ports without a separate timing observer", () => {
  const input = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use and apply to the wound or apply to the scalp after use.";
  const result = parseSig(input, { locale: "en" });
  for (const encoded of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    const decoded = importCanonicalCourse(JSON.parse(JSON.stringify(encoded)));
    const members = decoded.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(3);
    expect(members[0].choice).toBeUndefined();
    expect(members[1].target?.text).toBe("wound");
    expect(members[2].target?.text).toBe("scalp");
    expect(members[1].choice?.groupId).toBeDefined();
    expect(members[1].choice?.groupId).toBe(members[2].choice?.groupId);
    expect(members[1].choice?.branchId).not.toBe(members[2].choice?.branchId);
    expect(members[2].schedule?.recurrence?.activityTiming?.[0].relation).toBe("after");
  }
});

it("preserves selected nested scopes when there is no enclosing flat-scope requirement", () => {
  const result = parseSig("apply to the wound and apply to the scalp or apply to the arm and apply to the face or apply to the hand and apply to the back", { locale: "en" });
  expect(result.longText.match(/Choose one:/g)).toHaveLength(2);
  const members = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(members.map(member => member.target?.text)).toEqual(["wound", "scalp", "arm", "face", "hand", "back"]);
  expect(members.some(member => member.choice?.nested)).toBe(true);
});

it("finds the selected OR relation inside two members of the same enclosing branch", () => {
  const outer = { groupId: "outer", branchId: "first" };
  const a = { ...outer, nested: { groupId: "inner", branchId: "first" } };
  const b = { ...outer, nested: { groupId: "inner", branchId: "second" } };
  expect(sharesDisjointScope(a, b)).toBe(true);
  expect(sharesDisjointScope(a, outer)).toBe(false);
  expect(sharesDisjointScope(a, a)).toBe(false);
});
