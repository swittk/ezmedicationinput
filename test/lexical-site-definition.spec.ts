import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src";
import { resolveBodySiteLexeme } from "../src/body-site-grammar";

it("requires a definition only where the grammar requests a declared anatomical head", () => {
  const open = resolveBodySiteLexeme("unspecified region");
  expect(open?.displayText).toBe("unspecified region");
  expect(open?.definition).toBeUndefined();
  expect(resolveBodySiteLexeme("unspecified region", undefined, undefined, true)).toBeUndefined();
  for (const name of ["arm", "left ear", "the right eye", "ระหว่างนิ้ว"]) {
    const context = { bodySiteContext: "foot" };
    const site = resolveBodySiteLexeme(name, undefined, context);
    expect(site?.definition).toBeDefined();
    expect(resolveBodySiteLexeme(name, undefined, context, true)).toEqual(site);
  }
  const mapping = { graft: { text: "graft", routeHint: undefined } };
  expect(resolveBodySiteLexeme("graft", mapping, undefined, true)?.definition).toBe(mapping.graft);
});

it("keeps an oral tablet outside the Site vocabulary with a registered anatomical provider", () => {
  const native = getInstructionActionLocaleAdapter("en");
  const source = "1 tab PO BID";
  const before = parseSig(source);
  try {
    registerInstructionActionLocaleAdapter({ ...native, bodySiteObject(features) {
      return native.bodySiteObject!(features);
    } });
    const result = parseSig(source);
    expect(result).toEqual(before);
    const [dose] = result.fhir;
    expect(dose.site).toBeUndefined();
    expect(dose.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.timing?.repeat?.frequency).toBe(2);
  } finally { registerInstructionActionLocaleAdapter(native); }
  expect(parseSig(source)).toEqual(before);
});
