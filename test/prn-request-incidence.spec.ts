import { expect, it } from "vitest";
import { type PrnReasonLookupRequest } from "../src/types";
import { emptySynsem } from "../src/hpsg/signature";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { unifySynsem } from "../src/hpsg/unification";

function requests(count: number) {
  const inputText = new Array<string>(count).fill("pain").join(" or ");
  const result: PrnReasonLookupRequest[] = [];
  for (let i = 0; i < count; i++) result.push({
    text: "pain", originalText: "pain", normalized: "pain", canonical: "pain", isProbe: false,
    inputText, sourceText: "pain", range: { start: i * 8, end: i * 8 + 4 }
  });
  return result;
}

function combine(leftRequests: PrnReasonLookupRequest[], rightRequests: PrnReasonLookupRequest[]) {
  const left = emptySynsem(), right = emptySynsem();
  left.valence.prn = { enabled: true, lookupRequests: leftRequests };
  right.valence.prn = { enabled: true, lookupRequests: rightRequests };
  const result = unifySynsem(left, right, nativeUnificationContext({
    normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
  }));
  if (!result) throw new Error("compatible PRN request daughters must compose");
  return result.valence.prn?.lookupRequests;
}

it("retains independent source occurrences and the first exact request for each", () => {
  for (const count of [1, 2, 4, 8, 16, 32, 64, 128]) {
    const source = requests(count);
    const duplicate = source.map(request => ({ ...request, range: { ...request.range! } }));
    const result = combine(source, duplicate);
    expect(result).toHaveLength(count);
    for (let i = 0; i < count; i++) expect(result![i]).toBe(source[i]);
  }
});

it("keeps the full request comparison after source and text selection", () => {
  const original = requests(1)[0];
  const onset: PrnReasonLookupRequest = { ...original, triggerPhase: "onset" };
  const probe = { ...original, isProbe: true };
  const selectedSite = { ...original, locativeSiteCanonical: "left arm" };
  const result = combine([original], [{ ...original }, onset, probe, selectedSite]);
  expect(result).toHaveLength(4);
  for (const [i, request] of [original, onset, probe, selectedSite].entries()) expect(result![i]).toBe(request);
});

it("keeps unlocated requests and different source inputs under the same comparator", () => {
  const original = requests(1)[0], unlocated = { ...original, range: undefined };
  const otherInput = { ...unlocated, inputText: "pain after activity" };
  const result = combine([unlocated], [{ ...unlocated }, otherInput]);
  expect(result).toHaveLength(2);
  expect(result![0]).toBe(unlocated);
  expect(result![1]).toBe(otherInput);
});
