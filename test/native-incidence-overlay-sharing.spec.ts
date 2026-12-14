import { expect, it } from "vitest";
import { NativeIncidenceOwnership } from "../src/hpsg/native-incidence-ownership";

function sharedSparseSupport(width: number, groups: number): number {
  const stats = { requestActivationReads: 0, requestActivationWrites: 0,
    requestOwnershipChecks: 0, requestOwnershipProbes: 0 };
  const owner = new NativeIncidenceOwnership<{ readonly at: number }>(stats);
  const shared = {}, original = { at: 1 };
  for (let i = 0; i < groups; i++) owner.activate(shared, true, i, original);
  for (let i = 0; i < width; i += 2) owner.activate(shared, false, i, original);
  owner.flush(shared);
  // Actual later incidences have both sides. Their distinct left bindings
  // retain the same already-earliest right profile from the shared source.
  for (let i = 0; i < groups; i++) {
    const incidence = {}, event = { at: i + 2 };
    owner.activate(incidence, false, 0, event);
    owner.activate(incidence, true, i, event);
    owner.flush(incidence);
  }
  for (let i = 1; i < width; i += 2) owner.activate(shared, false, i, original);
  const before = stats.requestActivationReads + stats.requestActivationWrites;
  owner.flush(shared);
  const work = stats.requestActivationReads + stats.requestActivationWrites - before;
  for (let left = 0; left < groups; left++) for (let right = 0; right < width; right++)
    expect(owner.owner(left, right)).toBe(original);
  return work;
}

it.each([8, 16, 32])("shares sparse support merging across actual binding groups at width %s", width => {
  const one = sharedSparseSupport(width, 1);
  const many = sharedSparseSupport(width, width);
  // A second cohort shares the original sparse transform. Its remaining
  // cost is fixed lookup/publication work, independent of right-mask width.
  expect(many - one).toBeLessThanOrEqual(16 * (width - 1));
});
