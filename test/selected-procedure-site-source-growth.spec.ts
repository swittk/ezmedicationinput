import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([3, 4, 5, 6])("keeps all %d ordered Sites and the distinct measured recipient", count => {
  const phrases = ["Wash left elbow", "clean skin", "wash hands", "clean skin", "wash hands", "clean skin"];
  const sites = ["left elbow", "skin", "hands", "skin", "hands", "skin"].slice(0, count);
  const input = phrases.slice(0, count).concat("apply 1 g to the right knee daily").join(" then ");
  const result = parseSig(input, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
    const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].target?.text).toBe("right knee");
    expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.args[0].text)).toEqual(sites);
    for (let i = 0; i < actions.length; i++) {
      const span = actions[i].args[0].span!;
      expect(input.slice(span.start, span.end)).toBe(sites[i]);
    }
  }
});

it("keeps the provider-coded recipient independent of repeated preparation sites", () => {
  const input = Array(8).fill("clean skin").concat("apply 1 g to clinic port daily").join(" then ");
  const parsed = parseSig(input, { locale: "en", siteCodeMap: {
    "clinic port": { text: "clinic port", coding: { system: "urn:clinic:site", code: "port", display: "Clinic port" } }
  } });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const member = rows[0], actions = member.syntax!.instructionGraph!.actions;
    expect(member.target?.coding?.[0]?.code).toBe("port");
    expect(member.amounts?.[0]?.quantity?.value).toBe(1);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(actions).toHaveLength(8);
    for (const action of actions) {
      expect(action.predicate.lemma).toBe("clean");
      const site = action.args[0];
      expect(input.slice(site.span!.start, site.span!.end)).toBe("skin");
    }
  }
});

it("retains the original occurrence of each optional Site independently of the final dose", () => {
  const sites = ["blue flap", "clinic port", "skin", "wrist", "clinic port", "blue flap"];
  const input = sites.map(site => "clean " + site).concat("apply 1 g to right knee daily").join(" then ");
  const parsed = parseSig(input, { locale: "en", siteCodeMap: {
    "clinic port": { text: "clinic port", coding: { system: "urn:clinic:site", code: "port", display: "Clinic port" } },
    "blue flap": { text: "blue flap", coding: { system: "urn:clinic:site", code: "flap", display: "Blue flap" } }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const member = rows[0], actions = member.syntax!.instructionGraph!.actions;
    expect(member.target?.text).toBe("right knee");
    expect(member.amounts?.[0]?.quantity?.value).toBe(1);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(actions).toHaveLength(sites.length);
    let offset = 0;
    for (let i = 0; i < sites.length; i++) {
      const argument = actions[i].args[0], start = input.indexOf(sites[i], offset);
      expect(actions[i].predicate.lemma).toBe("clean");
      expect(argument.text).toBe(sites[i]);
      expect(argument.span).toEqual({ start, end: start + sites[i].length });
      if (sites[i] === "clinic port" || sites[i] === "blue flap")
        expect(argument.coding?.code).toBe(sites[i] === "clinic port" ? "port" : "flap");
      offset = start + sites[i].length;
    }
  }
});
