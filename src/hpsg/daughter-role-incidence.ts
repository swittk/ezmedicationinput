/** Append-only index of a production's receiver projections. A role bit
 * is a necessary grammatical port; sharing more than one bit does not
 * create another occurrence of the same pair. */
export class DaughterRoleRows {
  readonly masks: number[] = [];
  private readonly postings: number[][] = [];

  extend(length: number, mask: (i: number) => number): void {
    for (let i = this.masks.length; i < length; i++) {
      let roles = mask(i) | 0;
      this.masks.push(roles);
      while (roles) {
        const low = roles & -roles, bit = 31 - Math.clz32(low);
        (this.postings[bit] ??= []).push(i);
        roles ^= low;
      }
    }
  }

  window(from: number, to: number): DaughterRoleWindow {
    const starts: number[] = [], ends: number[] = [];
    let mask = 0;
    for (let bit = 0; bit < this.postings.length; bit++) {
      const row = this.postings[bit];
      if (!row?.length || from >= to || row[0] >= to || row[row.length - 1] < from) continue;
      const start = from === 0 ? 0 : lowerBound(row, from);
      const end = to === this.masks.length ? row.length : lowerBound(row, to);
      if (start === end) continue;
      starts[bit] = start; ends[bit] = end;
      mask |= 1 << bit;
    }
    return new DaughterRoleWindow(this.postings, starts, ends, mask);
  }
}

function lowerBound(row: readonly number[], value: number): number {
  let lo = 0, hi = row.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (row[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

class DaughterRoleWindow {
  constructor(private readonly rows: readonly (readonly number[])[],
    private readonly starts: readonly number[], private readonly ends: readonly number[],
    readonly mask: number) {}

  visit(roles: number, read: (i: number) => void): void {
    roles &= this.mask;
    if (!roles) return;
    const first = roles & -roles;
    if (roles === first) {
      const bit = 31 - Math.clz32(first), row = this.rows[bit];
      for (let i = this.starts[bit]; i < this.ends[bit]; i++) read(row[i]);
      return;
    }
    // Merge a fixed number of role postings in original source order.
    // Capture the window before delivery can append or schedule more rows.
    const bits: number[] = [], cursors: number[] = [];
    while (roles) {
      const low = roles & -roles, bit = 31 - Math.clz32(low);
      bits.push(bit); cursors.push(this.starts[bit]); roles ^= low;
    }
    while (true) {
      let next = Infinity;
      for (let i = 0; i < bits.length; i++) {
        const bit = bits[i], at = cursors[i];
        if (at < this.ends[bit]) next = Math.min(next, this.rows[bit][at]);
      }
      if (next === Infinity) return;
      for (let i = 0; i < bits.length; i++) {
        const bit = bits[i], at = cursors[i];
        if (at < this.ends[bit] && this.rows[bit][at] === next) cursors[i]++;
      }
      read(next);
    }
  }
}

/** Visit only matching role ports in the two disjoint append rectangles.
 * Keep the same left-major order as the production's original relation.
 * An empty role intersection never enters the pair scheduler. */
export function visitDaughterRoleDelta(left: DaughterRoleRows, right: DaughterRoleRows,
  oldLeft: number, oldRight: number, newLeft: number, newRight: number,
  visit: (l: number, r: number) => void): void {
  const rectangle = (leftStart: number, leftEnd: number, rightStart: number, rightEnd: number) => {
    if (leftStart === leftEnd || rightStart === rightEnd) return;
    const candidates = right.window(rightStart, rightEnd);
    if (!candidates.mask) return;
    left.window(leftStart, leftEnd).visit(candidates.mask, i => {
      candidates.visit(left.masks[i], j => visit(i, j));
    });
  };
  rectangle(oldLeft, newLeft, 0, newRight);
  rectangle(0, oldLeft, oldRight, newRight);
}
