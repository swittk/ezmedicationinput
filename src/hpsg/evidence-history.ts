import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import type { HpsgEvidence, HpsgSign } from "./signature";
import { coversInterval, materialize, nativeSourceMeaning } from "./source-history";
import type { NativeUnificationSource } from "./unification-contracts";
import type { JoinedCoverage, SourceVector } from "./source-history";

/** Native evidence retains each original rule and its exact source support.
 * Reading a rule or rank must not force the coverage vector. */
export type NativeEvidenceSource = Omit<HpsgEvidence, "tokenIndices"> & {
  readonly coverage: SourceVector<number>;
};

class NativeRuleTail {
  readonly length: number;
  readonly active: boolean;
  readonly plain: boolean;
  private readonly observed: (HpsgEvidence | undefined)[];

  constructor(private readonly entries: readonly NativeEvidenceSource[]) {
    this.length = entries.length;
    this.observed = new Array(entries.length);
    let active = false, plain = true;
    for (const entry of entries) {
      if (entry.scheduleFields?.length || entry.routeLexeme) active = true;
      if (Object.keys(entry).length !== 2) plain = false;
    }
    this.active = active;
    this.plain = plain;
  }

  ruleAt(index: number): string { return this.entries[index].rule; }

  readAll(): HpsgEvidence[] {
    const values = new Array<HpsgEvidence>(this.length);
    for (let i = 0; i < values.length; i++) values[i] = this.read(i);
    return values;
  }

  read(index = 0): HpsgEvidence {
    let value = this.observed[index];
    if (!value) {
      const { coverage, ...fields } = this.entries[index];
      value = { ...fields, get tokenIndices() { return materialize(coverage); } };
      this.observed[index] = value;
    }
    return value;
  }
}

type Tail = HpsgEvidence[] | NativeRuleTail;
type Proof = Tail | Branch;
interface Branch {
  readonly left: Proof;
  readonly right: Proof;
  readonly tail?: Tail;
  readonly length: number;
}

function flatten(proof: Proof): HpsgEvidence[] {
  if (Array.isArray(proof)) return proof;
  const result = new Array<HpsgEvidence>(proof.length);
  const stack: Proof[] = [proof];
  let at = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (Array.isArray(item)) {
      for (const entry of item) result[at++] = entry;
    } else if (item instanceof NativeRuleTail) {
      for (let i = 0; i < item.length; i++) result[at++] = item.read(i);
    }
    else {
      if (item.tail) stack.push(item.tail);
      stack.push(item.right, item.left);
    }
  }
  return result;
}

export type EvidenceSource = EvidenceHistory | EvidenceLeaf;
const histories = new WeakMap<HpsgSign | HpsgEvidence[], EvidenceSource>();

// Only these proof items enter the route and schedule observations of
// adjacent unification. Keep their relative order and original objects.
function contributes(proof: HpsgEvidence[]): boolean {
  for (const item of proof) if (item.scheduleFields?.length || item.routeLexeme) return true;
  return false;
}

export class EvidenceLeaf {
  readonly firstItem?: HpsgEvidence;
  readonly active?: HpsgEvidence[];
  constructor(readonly proof: HpsgEvidence[]) {
    this.firstItem = proof[0];
    if (contributes(proof)) this.active = proof;
  }
  read(): HpsgEvidence[] { return this.proof; }
  attach(sign: HpsgSign): HpsgSign {
    histories.set(sign, this);
    return sign;
  }
}

// A lexical or separately constructed sign contributes its original
// array. Shared arrays contribute the same leaf observation across signs.
function source(sign: HpsgSign) {
  let current = histories.get(sign);
  if (!current) {
    const proof = sign.evidence;
    current = histories.get(proof);
    if (!current) histories.set(proof, current = new EvidenceLeaf(proof));
    histories.set(sign, current);
  }
  return current;
}

export { source as evidenceHistory };

/** A construction retains the ordered histories, without copying its
 * daughters' proofs or retaining their signs. A full observer receives
 * the same dense array on every read. */
export class EvidenceHistory {
  readonly proof: Branch;
  readonly active?: Proof;
  readonly firstItem?: HpsgEvidence | NativeRuleTail;
  private materialized?: HpsgEvidence[];

  static withRule(left: HpsgSign | EvidenceSource, right: HpsgSign | EvidenceSource,
    rule: string, coverage: JoinedCoverage): EvidenceHistory {
    return new EvidenceHistory(left, right, new NativeRuleTail([{ rule, coverage }]));
  }

  static withRules(left: HpsgSign | EvidenceSource, right: HpsgSign | EvidenceSource,
    entries: readonly NativeEvidenceSource[]): EvidenceHistory {
    return new EvidenceHistory(left, right, new NativeRuleTail(entries));
  }

  constructor(left: HpsgSign | EvidenceSource, right: HpsgSign | EvidenceSource, tail: Tail) {
    const l = "proof" in left ? left : source(left);
    const r = "proof" in right ? right : source(right);
    const a = l.proof, b = r.proof;
    this.firstItem = a.length ? l.firstItem : b.length ? r.firstItem :
      Array.isArray(tail) ? tail[0] : tail;
    this.proof = { left: a, right: b, tail, length: a.length + b.length + tail.length };
    const x = l.active, y = r.active;
    const z = (Array.isArray(tail) ? contributes(tail) : tail.active) ? tail : undefined;
    if (x && y) this.active = { left: x, right: y, tail: z, length: x.length + y.length + (z?.length ?? 0) };
    else {
      const prior = x ?? y;
      this.active = prior && z ? { left: prior, right: z, length: prior.length + z.length } : prior ?? z;
    }
  }

  attach(sign: HpsgSign): HpsgSign {
    histories.set(sign, this);
    return sign;
  }

  read(): HpsgEvidence[] {
    return this.materialized ??= flatten(this.proof);
  }
}

export function evidenceLength(sign: HpsgSign): number {
  return histories.get(sign)?.proof.length ?? sign.evidence.length;
}

// Direct first-item predicates need no flattened history. Later
// ordinal reads descend the retained segments in their original order.
export function evidenceAt(sign: HpsgSign | EvidenceSource, index: number): HpsgEvidence | undefined {
  let history: EvidenceSource;
  if ("proof" in sign) history = sign;
  else {
    const original = histories.get(sign);
    if (!original) return sign.evidence[index];
    history = original;
  }
  if (!index) {
    const first = history.firstItem;
    return first instanceof NativeRuleTail ? first.read() : first;
  }
  if (index < 0 || index >= history.proof.length) return;
  let part: Proof = history.proof;
  while (!Array.isArray(part) && !(part instanceof NativeRuleTail)) {
    if (index < part.left.length) part = part.left;
    else {
      index -= part.left.length;
      if (index < part.right.length) part = part.right;
      else {
        index -= part.right.length;
        part = part.tail!;
      }
    }
  }
  return part instanceof NativeRuleTail ? part.read(index) : part[index];
}

// Adjunct equations observe membership, not derivation order. A compressed
// binary trie uses the smallest aligned power-of-two interval containing
// its ordinals. Thus equal sets have the same ordered children regardless
// of proof order or bracketing. A consecutive run is a single leaf,
// expanded at the same aligned split only when a sparse union needs it.
class TokenSet {
  constructor(readonly id: number, readonly start: number, readonly width: number,
    readonly left?: TokenSet, readonly right?: TokenSet,
    readonly first = start, readonly last = start) {}

  has(index: number): boolean {
    let node: TokenSet = this;
    while (node.left) node = index < node.start + node.width / 2 ? node.left : node.right!;
    return index === node.first || index > node.first && index <= node.last && Number.isInteger(index);
  }
}

interface TimingOwnership {
  when?: TokenSet;
  clock?: TokenSet;
  bridge?: TokenSet;
}

const empty: TimingOwnership = {};
const bridgeFields = ["boundsDuration", "duration", "durationMax", "durationUnit", "durationMaxUnit",
  "frequency", "frequencyMax", "period", "periodMax", "periodUnit", "count", "countMax"];

abstract class ProofIndex<T extends object> {
  private readonly observed = new WeakMap<Proof, T>();

  protected abstract local(entries: HpsgEvidence[]): T;
  protected abstract combine(a: T, b: T): T;

  // Lexical/route/temporal indices observe no fields on a plain rule.
  protected plainRule(_rule: string): T { return this.local([]); }

  protected summarize(root: Proof): T {
    const prior = this.observed.get(root);
    if (prior) return prior;
    if (Array.isArray(root)) {
      const value = this.local(root);
      this.observed.set(root, value);
      return value;
    }
    // A first query may see a long previously unobserved derivation.
    const stack: Proof[] = [root];
    while (stack.length) {
      const item = stack[stack.length - 1];
      if (Array.isArray(item)) this.observed.set(item, this.local(item));
      else if (item instanceof NativeRuleTail) {
        let value: T;
        if (!item.plain || !item.length) value = this.local(item.readAll());
        else {
          value = this.plainRule(item.ruleAt(0));
          for (let i = 1; i < item.length; i++) value = this.combine(value, this.plainRule(item.ruleAt(i)));
        }
        this.observed.set(item, value);
      }
      else {
        const left = this.observed.get(item.left), right = this.observed.get(item.right);
        if (!left) { stack.push(item.left); continue; }
        if (!right) { stack.push(item.right); continue; }
        const tail = item.tail && this.observed.get(item.tail);
        if (item.tail && !tail) { stack.push(item.tail); continue; }
        const pair = this.combine(left, right);
        this.observed.set(item, tail ? this.combine(pair, tail) : pair);
      }
      stack.pop();
    }
    return this.observed.get(root)!;
  }
}

// The sequence key is associative across derivations. Hash and length
// select candidates only. An equal candidate must match every argument
// in order, skipping shared, already interned pieces on both sides.
interface Arguments {
  id: number;
  length: number;
  hash: number;
  factor: number;
  item?: HpsgEvidence;
  left?: Arguments;
  right?: Arguments;
}

function sameArguments(a: Arguments, b: Arguments): boolean {
  if (a.length !== b.length) return false;
  if (a.item) return equalStructuredValues(a.item, b.item);
  if (a.left === b.left && a.right === b.right) return true;
  const x = [a], y = [b];
  while (x.length) {
    const l = x[x.length - 1], r = y[y.length - 1];
    if (l === r) { x.pop(); y.pop(); continue; }
    // Proper children were interned before either root. Distinct
    // handles of equal width already denote different sequences.
    if (l !== a && l.length === r.length) return false;
    if (l.length >= r.length) { x.pop(); x.push(l.right!, l.left!); }
    if (r.length >= l.length) { y.pop(); y.push(r.right!, r.left!); }
  }
  return true;
}

function argumentEvidence(item: HpsgEvidence): boolean {
  return !!(item.lexicalCategory || item.scheduleFields || item.scheduleDefault ||
    item.routeLexeme || item.configuredRoute || item.coordination);
}

interface Observation {
  length: number;
  first?: Pick<HpsgEvidence, "rule" | "lexicalCategory">;
  second?: Pick<HpsgEvidence, "rule" | "lexicalCategory">;
  ordered: boolean;
  args?: Arguments;
}

export class ArgumentEvidenceIndex extends ProofIndex<Observation> {
  private readonly buckets = new Map<number, Arguments[]>();
  private readonly values = new WeakMap<object, number>();
  private next = 0;

  private intern(value: Arguments): Arguments {
    const key = value.hash ^ Math.imul(value.length, 0x9e3779b1);
    const candidates = this.buckets.get(key);
    if (candidates) {
      for (const prior of candidates) if (sameArguments(prior, value)) return prior;
      candidates.push(value);
    } else this.buckets.set(key, [value]);
    value.id = ++this.next;
    return value;
  }

  private concat(left?: Arguments, right?: Arguments) {
    if (!left || !right) return left ?? right;
    return this.intern({ id: 0, left, right, length: left.length + right.length,
      hash: (Math.imul(left.hash, right.factor) + right.hash) | 0,
      factor: Math.imul(left.factor, right.factor) });
  }

  protected local(entries: HpsgEvidence[]): Observation {
    let args: Arguments | undefined, ordered = false;
    for (const item of entries) {
      if (argumentEvidence(item)) args = this.concat(args, this.intern({ id: 0, length: 1, item,
        hash: hashStructuredValue(item, this.values), factor: 0x01000193 }));
      if (item.rule === "hpsg.cx.utterance.ordered-administration-point") ordered = true;
    }
    return { length: entries.length, first: entries[0], second: entries[1], ordered, args };
  }

  protected plainRule(rule: string): Observation {
    return { length: 1, first: { rule }, ordered: rule === "hpsg.cx.utterance.ordered-administration-point" };
  }

  protected combine(a: Observation, b: Observation): Observation {
    if (!a.length || !b.length) return a.length ? a : b;
    return { length: a.length + b.length, first: a.first, second: a.length > 1 ? a.second : b.first,
      ordered: a.ordered || b.ordered, args: this.concat(a.args, b.args) };
  }

  argumentsOf(sign: HpsgSign | EvidenceSource): number {
    return this.summarize("proof" in sign ? sign.proof : histories.get(sign)?.proof ?? sign.evidence).args?.id ?? 0;
  }

  read(sign: HpsgSign | EvidenceSource) {
    const value = this.summarize("proof" in sign ? sign.proof : histories.get(sign)?.proof ?? sign.evidence);
    return [value.args?.id, value.ordered, value.first?.rule === "hpsg.lex.action.resultComplement",
      value.first?.lexicalCategory === "workflow", value.second?.lexicalCategory === "connector"];
  }
}

/** Local to one unification context. Numeric handles are compared
 * only within each operand plan. Keep the selected ordered proof entirely separate. */
abstract class ProofTokenIndex<T extends object> extends ProofIndex<T> {
  private readonly tokens = new Map<number, TokenSet>();
  private lists?: WeakMap<number[], TokenSet>;
  private readonly pairs = new Map<TokenSet, Map<TokenSet, TokenSet>>();
  private next = 1;

  private runs?: Map<number, Map<number, TokenSet>>;

  private run(first: number, last: number): TokenSet {
    if (first === last) return this.token(first);
    let ends = this.runs?.get(first);
    if (!ends) (this.runs ??= new Map()).set(first, ends = new Map());
    let node = ends.get(last);
    if (!node) {
      let width = 2;
      while (Math.floor(first / width) !== Math.floor(last / width)) width *= 2;
      node = new TokenSet(this.next++, Math.floor(first / width) * width, width, undefined, undefined, first, last);
      ends.set(last, node);
    }
    return node;
  }

  private join(left: TokenSet, right: TokenSet, start: number, width: number): TokenSet {
    if (!left.left && !right.left && left.last + 1 === right.first) return this.run(left.first, right.last);
    let children = this.pairs.get(left);
    if (!children) this.pairs.set(left, children = new Map());
    let node = children.get(right);
    if (!node) children.set(right, node = new TokenSet(this.next++, start, width, left, right));
    return node;
  }

  private unions?: WeakMap<TokenSet, WeakMap<TokenSet, TokenSet>>;

  protected union(a?: TokenSet, b?: TokenSet): TokenSet | undefined {
    if (!a || a === b) return b;
    if (!b) return a;
    if (!a.left && !b.left && a.first <= b.last + 1 && b.first <= a.last + 1)
      return this.run(Math.min(a.first, b.first), Math.max(a.last, b.last));
    if (a.width < b.width || a.width === b.width && a.id > b.id) { const t = a; a = b; b = t; }
    // Only overlapping branches can expand more than one source path.
    // Reuse their exact union across all contributing proof parents.
    if (b.width === 1 || b.start < a.start || b.start >= a.start + a.width) return this.mergeTokens(a, b);
    let row = this.unions?.get(a);
    if (!row) (this.unions ??= new WeakMap()).set(a, row = new WeakMap());
    const prior = row.get(b);
    if (prior) return prior;
    const result = this.mergeTokens(a, b);
    row.set(b, result);
    return result;
  }

  private mergeTokens(a: TokenSet, b: TokenSet): TokenSet {
    // Aligned intervals either nest or are disjoint. Only shared
    // intervals require descent. Reuse every unaffected subtree.
    if (b.start >= a.start && b.start < a.start + a.width) {
      const middle = a.start + a.width / 2;
      const left = a.left ?? this.run(a.first, middle - 1), right = a.right ?? this.run(middle, a.last);
      if (a.width === b.width)
        return this.join(this.union(left, b.left ?? this.run(b.first, middle - 1))!,
          this.union(right, b.right ?? this.run(middle, b.last))!, a.start, a.width);
      return b.start < middle
        ? this.join(this.union(left, b)!, right, a.start, a.width)
        : this.join(left, this.union(right, b)!, a.start, a.width);
    }
    const first = a.start < b.start ? a : b, last = first === a ? b : a;
    let width = a.width * 2;
    while (Math.floor(first.start / width) !== Math.floor(last.start / width)) width *= 2;
    return this.join(first, last, Math.floor(first.start / width) * width, width);
  }

  protected token(index: number): TokenSet {
    let token = this.tokens.get(index);
    if (!token) this.tokens.set(index, token = new TokenSet(this.next++, index, 1));
    return token;
  }

  protected coverage(indices: number[]): TokenSet | undefined {
    if (!indices.length) return;
    if (indices.length === 1) return this.token(indices[0]);
    const prior = this.lists?.get(indices);
    if (prior) return prior;
    const first = indices[0], last = indices[indices.length - 1];
    let result: TokenSet;
    if (coversInterval(indices, first, last + 1)) result = this.run(first, last);
    else {
      result = this.token(first);
      for (let i = 1; i < indices.length; i++) result = this.union(result, this.token(indices[i]))!;
    }
    (this.lists ??= new WeakMap()).set(indices, result);
    return result;
  }
}

export class TimingEvidenceIndex extends ProofTokenIndex<TimingOwnership> {
  protected local(entries: HpsgEvidence[]): TimingOwnership {
    const value: TimingOwnership = {};
    for (const proof of entries) {
      const fields = proof.scheduleFields;
      if (!fields?.length) continue;
      const event = fields.indexOf("when") >= 0, time = fields.indexOf("timeOfDay") >= 0;
      const gap = fields.every(field => bridgeFields.indexOf(field) >= 0);
      if (!event && !time && !gap) continue;
      const covered = this.coverage(proof.tokenIndices);
      if (event) value.when = this.union(value.when, covered);
      if (time) value.clock = this.union(value.clock, covered);
      if (gap) value.bridge = this.union(value.bridge, covered);
    }
    return value;
  }

  protected combine(a: TimingOwnership, b: TimingOwnership): TimingOwnership {
    return { when: this.union(a.when, b.when), clock: this.union(a.clock, b.clock),
      bridge: this.union(a.bridge, b.bridge) };
  }

  read(sign: HpsgSign | EvidenceSource): TimingOwnership {
    const root = ("proof" in sign ? sign : source(sign)).active;
    return root ? this.summarize(root) : empty;
  }
}

// Persistent two-coordinate index. Site selection uses (end, start)
// and Route admission uses (split boundary, lexical code).
interface SourceGroup {
  lo: number;
  width: number;
  inner?: SourceGroup;
  order?: RouteOrder;
  tokens: TokenSet;
  left?: SourceGroup;
  right?: SourceGroup;
}

function exactGroup(group: SourceGroup, key: number) {
  while (group.left) group = key < group.lo + group.width / 2 ? group.left : group.right!;
  return group.lo === key ? group : undefined;
}

abstract class SourceEvidenceIndex<T extends object> extends ProofTokenIndex<T> {
  private merges?: WeakMap<SourceGroup, WeakMap<SourceGroup, SourceGroup>>;

  protected group(a?: SourceGroup, b?: SourceGroup, reversed = false): SourceGroup | undefined {
    if (!a || a === b) return b;
    if (!b) return a;
    // A ranked parent may reuse either immutable operand. Key the
    // complete source groups in proof order, never just their token sets.
    // Singletons touch only one path and need no pair table.
    if (!a.left || !b.left) return this.mergeGroups(a, b, reversed);
    const first = reversed ? b : a, second = reversed ? a : b;
    let row = this.merges?.get(first);
    if (!row) (this.merges ??= new WeakMap()).set(first, row = new WeakMap());
    const prior = row.get(second);
    if (prior) return prior;
    const result = this.mergeGroups(first, second, false);
    row.set(second, result);
    return result;
  }

  private mergeGroups(a: SourceGroup, b: SourceGroup, reversed: boolean): SourceGroup {
    const tokens = this.union(a.tokens, b.tokens)!;
    if (a.width < b.width) { const t = a; a = b; b = t; reversed = !reversed; }
    let lo = a.lo, width = a.width;
    if (b.lo < lo || b.lo >= lo + width) {
      const left = b.lo < lo ? b : a, right = left === a ? b : a;
      do width *= 2;
      while (Math.floor(left.lo / width) !== Math.floor(right.lo / width));
      lo = Math.floor(left.lo / width) * width;
      return { lo, width, tokens, left, right };
    }
    if (width === 1) {
      if (a.order !== undefined) {
        const first = reversed ? b : a, second = reversed ? a : b;
        return tokens === first.tokens ? first : { lo, width, tokens, order: [first.order!, second.order!] };
      }
      const inner = this.group(a.inner, b.inner, reversed);
      return tokens === a.tokens && inner === a.inner ? a : { lo, width, tokens, inner };
    }
    if (width === b.width) return { lo, width, tokens,
      left: this.group(a.left, b.left, reversed), right: this.group(a.right, b.right, reversed) };
    return b.lo < lo + width / 2
      ? { lo, width, tokens, left: this.group(a.left, b, reversed), right: a.right }
      : { lo, width, tokens, left: a.left, right: this.group(a.right, b, reversed) };
  }
}

interface EventOwnership {
  sites?: SourceGroup;
  unlocated?: TokenSet;
  conjunctions?: TokenSet;
}

export class EventEvidenceIndex extends SourceEvidenceIndex<EventOwnership> {
  constructor(private readonly tokensByIndex: readonly HpsgSign["tokens"][number][]) { super(); }

  protected local(entries: HpsgEvidence[]): EventOwnership {
    const result: EventOwnership = {};
    for (const proof of entries) {
      if (proof.lexicalCategory !== "site" && proof.lexicalCategory !== "connector") continue;
      const indices = proof.tokenIndices;
      if (proof.lexicalCategory === "site" && indices.length) {
        const start = this.tokensByIndex[indices[0]]?.sourceStart;
        const end = this.tokensByIndex[indices[indices.length - 1]]?.sourceEnd;
        const tokens = this.coverage(indices)!;
        // Source-less support stays in all Sites without licensing a
        // finite selected endpoint.
        if (start === undefined || end === undefined) result.unlocated = this.union(result.unlocated, tokens);
        else result.sites = this.group(result.sites,
          { lo: end, width: 1, tokens, inner: { lo: start, width: 1, tokens } });
      } else if (proof.coordination === "conjunction" && indices.length === 1)
        result.conjunctions = this.union(result.conjunctions, this.coverage(indices));
    }
    return result;
  }

  protected combine(a: EventOwnership, b: EventOwnership): EventOwnership {
    if (!a.sites && !a.unlocated && !a.conjunctions) return b;
    if (!b.sites && !b.unlocated && !b.conjunctions) return a;
    return { sites: this.group(a.sites, b.sites), unlocated: this.union(a.unlocated, b.unlocated),
      conjunctions: this.union(a.conjunctions, b.conjunctions) };
  }

  // One exact end path, then a start prefix. Whole left subtrees
  // already carry their token unions. Cache the prefix on that end
  // leaf so descendants extending other ends share the same result.
  private prefixes?: WeakMap<SourceGroup, Map<number, TokenSet | null>>;

  private selected(group: SourceGroup, start: number, end: number): TokenSet | undefined {
    const matched = exactGroup(group, end);
    if (!matched) return;
    let node = matched.inner!;
    if (start < node.lo) return;
    if (start >= node.lo + node.width - 1) return node.tokens;
    let queries = this.prefixes?.get(node);
    if (!queries) (this.prefixes ??= new WeakMap()).set(node, queries = new Map());
    const known = queries.get(start);
    if (known !== undefined) return known ?? undefined;
    let tokens: TokenSet | undefined;
    while (node.left) {
      if (start < node.lo + node.width / 2) node = node.left;
      else {
        tokens = this.union(tokens, node.left.tokens);
        node = node.right!;
      }
    }
    if (node.lo <= start) tokens = this.union(tokens, node.tokens);
    queries.set(start, tokens ?? null);
    return tokens;
  }

  read(sign: HpsgSign) {
    const value = this.summarize(histories.get(sign)?.proof ?? sign.evidence);
    const range = sign.synsem.valence.site?.range;
    const selected = range && value.sites && this.selected(value.sites, range.start, range.end);
    return { sites: this.union(value.sites?.tokens, value.unlocated), selected, conjunctions: value.conjunctions };
  }
}

// A route proof belongs to one split boundary and one lexical code.
// Admission reads its endpoint set. Only the actual compound selector
// needs first-occurrence order, which survives rebracketing and repeats.
type RouteOrder = number | [RouteOrder, RouteOrder];
interface RouteOwnership { boundaries?: SourceGroup }

class RouteEvidenceIndex extends SourceEvidenceIndex<RouteOwnership> {
  private readonly codes = new Map<NonNullable<HpsgEvidence["routeLexeme"]>, number>();

  constructor(private readonly left: boolean) { super(); }

  protected local(entries: HpsgEvidence[]): RouteOwnership {
    const result: RouteOwnership = {};
    for (const item of entries) {
      if (!item.routeLexeme || !item.tokenIndices.length) continue;
      let code = this.codes.get(item.routeLexeme);
      if (code === undefined) this.codes.set(item.routeLexeme, code = this.codes.size);
      const indices = item.tokenIndices, first = indices[0], last = indices[indices.length - 1];
      const endpoint = this.left ? first : last, tokens = this.token(endpoint);
      result.boundaries = this.group(result.boundaries, { lo: this.left ? last : first, width: 1, tokens,
        inner: { lo: code, width: 1, tokens, order: endpoint } });
    }
    return result;
  }

  protected combine(a: RouteOwnership, b: RouteOwnership): RouteOwnership {
    if (!a.boundaries || !b.boundaries) return a.boundaries ? a : b;
    return { boundaries: this.group(a.boundaries, b.boundaries) };
  }

  private selected(proof: Proof | undefined, route: NonNullable<HpsgEvidence["routeLexeme"]> | undefined, start: number, end: number) {
    if (!route || !proof) return;
    const root = this.summarize(proof).boundaries;
    const code = this.codes.get(route);
    if (!root || code === undefined) return;
    const boundary = exactGroup(root, this.left ? end - 1 : start);
    return boundary && exactGroup(boundary.inner!, code);
  }

  read(sign: HpsgSign) {
    return this.selected(source(sign).active, sign.synsem.head.route?.code,
      sign.span.start, sign.span.end);
  }

  readHistory(history: ReturnType<typeof source>, route: NonNullable<HpsgEvidence["routeLexeme"]> | undefined, start: number, end: number) {
    return this.selected(history.active, route, start, end);
  }
}

const prefixes = new WeakMap<object, RouteEvidenceIndex>();
const suffixes = new WeakMap<object, RouteEvidenceIndex>();

function routeGroup(scope: object, sign: HpsgSign | NativeUnificationSource, left: boolean) {
  const plans = left ? prefixes : suffixes;
  let index = plans.get(scope);
  if (!index) plans.set(scope, index = new RouteEvidenceIndex(left));
  if (!("producing" in sign)) return index.read(sign);
  if (sign.nativeSign) return index.read(sign.nativeSign);
  const meaning = nativeSourceMeaning(sign);
  const route = ("procedure" in meaning ? meaning.procedure.head : meaning.head)?.route;
  return index.readHistory(sign.history, route?.code, sign.span.start, sign.span.end);
}

export function routeMembership(scope: object, sign: HpsgSign, left: boolean) {
  return routeGroup(scope, sign, left)?.tokens.id;
}

/** The native source retains the same ordered active proof and exact
 * lexical route code. Read the existing RouteEvidenceIndex at its source
 * boundary without manufacturing a Sign or flattening the proof. */
export function routeHistoryMembership(scope: object, history: ReturnType<typeof source>,
  route: NonNullable<HpsgEvidence["routeLexeme"]> | undefined, start: number, end: number, left: boolean) {
  const plans = left ? prefixes : suffixes;
  let index = plans.get(scope);
  if (!index) plans.set(scope, index = new RouteEvidenceIndex(left));
  return index.readHistory(history, route, start, end)?.tokens.id;
}

const emptyRanks: ReadonlyMap<number, number> = new Map();
const orderedRanks = new WeakMap<SourceGroup, ReadonlyMap<number, number>>();

export function routeEndpoints(scope: object, sign: HpsgSign | NativeUnificationSource, left: boolean): ReadonlyMap<number, number> {
  const group = routeGroup(scope, sign, left);
  if (!group) return emptyRanks;
  const prior = orderedRanks.get(group);
  if (prior) return prior;
  const ranks = new Map<number, number>();
  const pending = [group.order!];
  const seen = new Set<RouteOrder>();
  while (pending.length) {
    const part = pending.pop()!;
    if (typeof part === "number") {
      if (!ranks.has(part)) ranks.set(part, ranks.size);
    } else if (!seen.has(part)) {
      seen.add(part);
      pending.push(part[1], part[0]);
    }
  }
  orderedRanks.set(group, ranks);
  return ranks;
}
