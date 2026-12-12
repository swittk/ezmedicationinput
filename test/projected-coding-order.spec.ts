import { expect, it } from "vitest";
import { parseSig, parseSigAsync } from "../src";

const twoSites = "Apply 1 g to the left knee in the morning and 2 g to the right knee at bedtime";

it("resolves each selected target in source order, with no probes from the chart", () => {
  const calls: string[] = [];
  const parsed = parseSig(twoSites, { siteCodeResolvers: [request => {
    calls.push("first " + request.text);
    return undefined;
  }, request => {
    calls.push("second " + request.text);
    return { text: request.text, coding: { system: "urn:clinic", code: request.text } };
  }] });
  expect(calls).toEqual(["first left knee", "second left knee", "first right knee", "second right knee"]);
  expect(parsed.fhir.map(row => [row.site?.coding?.[0]?.code, row.doseAndRate?.[0]?.doseQuantity?.value]))
    .toEqual([["left knee", 1], ["right knee", 2]]);
});

it("finishes async PRN coding before resolving the selected site and stops at a thrown error", async () => {
  const source = "Instill 1 drop in the left eye twice daily as needed for irritation";
  const trace: string[] = [];
  const blocked = new Error("site unavailable");
  const result = parseSigAsync(source, {
    prnReasonResolvers: async request => {
      trace.push("enter " + request.text);
      await Promise.resolve();
      trace.push("leave " + request.text);
      return undefined;
    },
    siteCodeResolvers: [async request => {
      trace.push("enter " + request.text);
      throw blocked;
    }, request => {
      trace.push("unexpected " + request.text);
      return undefined;
    }]
  });
  await expect(result).rejects.toBe(blocked);
  expect(trace).toEqual(["enter irritation", "leave irritation", "enter left eye"]);
});
