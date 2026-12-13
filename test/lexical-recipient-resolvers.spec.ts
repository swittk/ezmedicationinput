import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, parseSigAsync, toFhirR5Dosages } from "../src";

const source = "ทาที่แผลตอนเช้า ทาที่แขนตอนเที่ยง";
const order = [["แผล", 5, 8], ["แขน", 21, 24]];
const from = "2027-01-04T00:00:00Z";
const day = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "07:15", NOON: "12:10" }, limit: 2 };

it.each(["sync", "async"])("resolves the selected anatomical targets in source order with %s providers", async kind => {
  const requests: unknown[] = [], seen: unknown[] = [];
  const first = (request: {text: string}) => {
    requests.push(request);
    return undefined;
  };
  const second = (request: {text: string, range?: {start: number, end: number}}) => {
    expect(request).toEqual(requests[seen.length]);
    seen.push([request.text, request.range?.start, request.range?.end]);
    return { text: "target " + request.text, coding: { system: "urn:local:anatomy", code: request.text } };
  };
  const parsed = kind === "sync" ? parseSig(source, { siteCodeResolvers: [first, second] }) :
    await parseSigAsync(source, { siteCodeResolvers: [async x => first(x), async x => second(x)] });
  expect(seen).toEqual(order);
  expect(requests).toHaveLength(2);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const input = structuredClone(data);
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(r => [r.target?.coding?.[0]?.code, r.schedule?.recurrence?.anchors]))
      .toEqual([["แผล", ["MORN"]], ["แขน", ["NOON"]]]);
    const due = nextDueDosesDetailed(input, day);
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.coding?.[0]?.code]))
      .toEqual([["07:15", "แผล"], ["12:10", "แขน"]]);
  }
});

it.each([1, 2])("stops before any further resolver call on failure at site %i", async index => {
  const seen: string[] = [];
  const failure = new Error("site unavailable");
  const resolve = (r: {text: string}) => {
    seen.push(r.text);
    if (seen.length === index) throw failure;
    return undefined;
  };
  const result = parseSigAsync(source, { siteCodeResolvers: async r => resolve(r) });
  await expect(result).rejects.toBe(failure);
  expect(seen).toEqual(["แผล", "แขน"].slice(0, index));
});

it.each(["sync", "async"])("resolves both guarded sites without a supplied cadence using %s lookup", async kind => {
  const text = "ถ้าความดันตัวบนต่ำกว่า 90 ให้หยอดตาขวา 1 หยด ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้หยอดตาซ้าย 2 หยด";
  const seen: string[] = [];
  const lookup = (request: { text: string, range?: { start: number, end: number } }) => {
    seen.push(text.slice(request.range!.start, request.range!.end));
    return { text: request.text, coding: { system: "urn:local:site", code: "site-" + seen.length } };
  };
  const p = kind === "sync" ? parseSig(text, { siteCodeResolvers: lookup }) :
    await parseSigAsync(text, { siteCodeResolvers: async request => lookup(request) });
  expect(seen).toEqual(["ตาขวา", "ตาซ้าย"]);
  for (const d of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(d))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => a.target?.coding?.[0]?.code)).toEqual(["site-1", "site-2"]);
    expect(rows.map(a => a.predicate)).toMatchObject([{ name: "sbp" }, { name: "ชีพจร" }]);
  }
});
