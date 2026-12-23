import type { TextRange } from "../types";
import { HPSG_TYPE_SYSTEM } from "./type-system";
import type { HpsgActiveConstraint, HpsgNativePayload, HpsgCurrentDaughterQuery, HpsgDaughterProjectionInputs, HpsgRestrictedProduction, HpsgMotherAcceptance, HpsgDaughterDeduction, HpsgDaughterPorts, HpsgPhraseRule, HpsgNominatedRule, HpsgDaughterKeyValue, HpsgDaughterRelation, HpsgDaughterValueKey, HpsgPhraseDaughterKeys, HpsgSign } from "./signature";

type Term = object | number;
const negativeZero: object = {};

// Every admitted pair shares a key of its declared primary join. An
// operand with no such key has no result for any partner; its complete
// history remains on the support, not on a distinct grammatical state.
const emptyDaughterPort: object = {};


// Object-valued terms must not keep retired signs or their source graphs
// alive merely because the bound plan still has another current reader.
class TermMap<T> {
  private numbers?: Map<number, T>;
  private objects?: WeakMap<object, T>;
  get(term: Term): T | undefined {
    return typeof term === "number" ? this.numbers?.get(term) : this.objects?.get(term);
  }
  set(term: Term, value: T): void {
    if (typeof term === "number") (this.numbers ??= new Map()).set(term, value);
    else (this.objects ??= new WeakMap()).set(term, value);
  }
}

type PortAxes = readonly [WeakMap<object, object>, WeakMap<object, object>];

class Observations {
  private projections?: WeakMap<HpsgDaughterPorts, PortAxes>;
  readonly left = new WeakMap<object, Binding>();
  readonly right: WeakMap<object, Binding>;
  readonly decisions: TermMap<TermMap<boolean>>[] = [];
  constructor(relations: readonly HpsgDaughterRelation[]) {
    this.right = relations.every(relation => relation.left === relation.right) ? this.left : new WeakMap();
  }

  // A bound equation observes immutable signs through one receiving
  // projection. Chart and forest indexes share those port computations;
  // a refined projection keeps its own axes and support remains local.
  ports(projection: HpsgDaughterPorts): PortAxes {
    const projections = this.projections ??= new WeakMap();
    let axes = projections.get(projection);
    if (!axes) projections.set(projection, axes = [new WeakMap(), new WeakMap()]);
    return axes;
  }
}

/** A deduction is identified by the two input states in one production.
 * The chart and the staged reader can share the immutable relation while
 * keeping their support, phase and mother competitions independent. */
class Deductions {
  private readonly lefts = new WeakMap<object, WeakMap<object, HpsgDaughterDeduction>>();
  private facts?: WeakMap<readonly HpsgDaughterRelation[], Observations[]>;

  // A receiving plan can refine ports without changing its equations.
  // A different equation view or primary contract owns different facts.
  observations(relations: readonly HpsgDaughterRelation[], total: boolean): Observations {
    const cache = this.facts ??= new WeakMap();
    let modes = cache.get(relations);
    if (!modes) cache.set(relations, modes = []);
    return modes[total ? 1 : 0] ??= new Observations(relations);
  }

  get(left: object, right: object) {
    if (left === emptyDaughterPort || right === emptyDaughterPort) left = right = emptyDaughterPort;
    return this.lefts.get(left)?.get(right);
  }

  bind(left: object, right: object, meaning?: (port: object) => object): HpsgDaughterDeduction {
    // No opposite payload can distinguish a deduction with an empty input.
    if (left === emptyDaughterPort || right === emptyDaughterPort) left = right = emptyDaughterPort;
    let rights = this.lefts.get(left);
    if (!rights) this.lefts.set(left, rights = new WeakMap());
    let key = rights.get(right);
    if (!key) {
      // Rank and support stay on this key. Only grammar phases consuming
      // the pure projection can reuse a different weight's result.
      key = meaning ? { meaning: this.bind(
        left === emptyDaughterPort ? left : meaning(left),
        right === emptyDaughterPort ? right : meaning(right)) } : {};
      rights.set(right, key);
    }
    return key;
  }
}

type CheckedGuard = HpsgRestrictedProduction<unknown>["liveAdmits"];
type DaughterPublication = (left: HpsgSign, right: HpsgSign, acceptance: HpsgMotherAcceptance | undefined,
  deduction: HpsgDaughterDeduction, checkedGuard?: CheckedGuard) => HpsgSign | undefined;
interface DaughterInvocation {
  readonly combine: (index: Pick<DaughterRelationIndex<Operand>, "admits" | "deduction">,
    left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance,
    checkedGuard?: CheckedGuard) => HpsgSign | undefined;
  readonly publish: DaughterPublication;
}

// The compiler binds the existing producer and lexical context. Its
// method survives the chart's signed-port plan refinement. Each index
// retains the refined ports and support of its actual receiving plan.
const invocations = new WeakMap<CompiledDaughterPlan["combine"], DaughterInvocation>();
const chartPublications = new WeakMap<object, DaughterPublication>();

/** The grammar's existing open-interface relation, bound to this parse.
 * Actual native daughters are used only by classification and realization. */
export interface CompiledConstraintPlan {
  readonly production: object;
  readonly publishedCurrent?: (operation: object, selected: HpsgActiveConstraint) => object | undefined;
  readonly nativePayload?: HpsgNativePayload;
  readonly constructedRoles?: (producer: object, state?: HpsgActiveConstraint, end?: number) => { left: number; right: number } | undefined;
  classify(sign: HpsgSign, identity: number, rankFeatureLimit?: number,
    sharedSources?: readonly TextRange[]): HpsgActiveConstraint | undefined;
  compose(left: HpsgActiveConstraint, right: HpsgActiveConstraint,
    start: number, split: number, end: number, packed?: true): HpsgActiveConstraint | undefined;
  readonly project?: (producer: object, active: HpsgActiveConstraint,
    start: number, end: number, inputs?: HpsgDaughterProjectionInputs) => HpsgActiveConstraint | undefined | null;
}

export interface CompiledDaughterPlan {
  /** The first relation of a relational production is a total join.
   * Sparse values are legal only on its subsequent refinements. */
  readonly production: object | undefined;
  readonly deductions: Deductions;
  readonly constraint?: CompiledConstraintPlan;
  /** Original native stage, bound once with this receiving plan. */
  readonly currentQuery?: HpsgCurrentDaughterQuery;
  readonly equations: readonly HpsgDaughterRelation[];
  /** Original sole alternative, checked before the remaining equations. */
  readonly named?: HpsgDaughterRelation;
  readonly ports?: HpsgDaughterPorts;
  /** Invoke one named pair in this lexical context. The producer still
   * reads its current guards and acceptance. No mother is retained.
   * A caller proving a closed root remains responsible for its bound
   * outside predicate. This entry also serves partial native proofs. */
  combine(left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance,
    observation?: "port" | "ordinal"): HpsgSign | undefined;
}

type Operand = { readonly sign?: HpsgSign; readonly payload?: object; readonly payloadOwner?: object; readonly live?: boolean };
type DaughterInput = HpsgSign | Operand;

function daughterPayload(value: DaughterInput, owner: object | undefined): object | undefined {
  return owner !== undefined && "payload" in value && value.payloadOwner === owner ? value.payload : undefined;
}

function daughterSign(value: DaughterInput): HpsgSign {
  const sign = "synsem" in value ? value : value.sign;
  if (!sign) throw new TypeError("Foreign daughter observation requires its original Sign");
  return sign;
}

// Own sources keep their identity after materialization. A foreign receiver
// observes the genuine Sign published by the original producing operation.
// The mutable live entry is support, never the semantic cache key.
function daughterIdentity(value: DaughterInput, owner: object | undefined): object {
  return daughterPayload(value, owner) ?? daughterSign(value);
}

function active(value: Operand): boolean {
  return !!(value.payload ?? value.sign) && value.live !== false;
}

/** The active term may outlive its first proof. An earlier demand
 * can consult only the proofs that existed at its own frontier. */
export class DaughterFactor<T extends Operand> {
  readonly witnesses: T[] = [];
  private first = 0;
  private seen?: WeakSet<T>;
  constructor(readonly port: object) {}

  /** The declared primary join has no key for this fixed operand. */
  get empty(): boolean { return this.port === emptyDaughterPort; }

  retain(entry: T): void {
    const n = this.witnesses.length;
    if (n) {
      if (this.witnesses[n - 1] === entry) return;
      if (!this.seen) this.seen = new WeakSet(this.witnesses);
      if (this.seen.has(entry)) return;
      this.seen.add(entry);
    }
    this.witnesses.push(entry);
  }

  current(through = this.witnesses.length): T | undefined {
    while (this.first < this.witnesses.length && !active(this.witnesses[this.first])) this.first++;
    return this.first < through ? this.witnesses[this.first] : undefined;
  }
}

type Revision = { withdraw(entry: Operand): void };
const dependencies = new WeakMap<Operand, Set<Revision>>();

/** Withdraw only the exposed support. A resumed prefix retains its
 * original witnesses and orders independently of the current row. */
export function retireDaughter(value: Operand): void {
  const rows = dependencies.get(value);
  if (!rows) return;
  dependencies.delete(value);
  for (const row of rows) row.withdraw(value);
}

class PortRow<T extends Operand> {
  through = 0;
  private visible?: T[] = [];
  private readonly live = new Map<T, DaughterFactor<T>>();
  readonly order = new WeakMap<T, number>();

  expose(entry: T, state: DaughterFactor<T>): void {
    this.live.set(entry, state);
    this.visible?.push(entry);
    let rows = dependencies.get(entry);
    if (!rows) dependencies.set(entry, rows = new Set());
    rows.add(this);
  }

  withdraw(entry: T): void {
    const state = this.live.get(entry)!;
    this.live.delete(entry);
    this.visible = undefined;
    const next = state.current();
    if (next) this.expose(next, state);
  }

  read(): T[] {
    // Only requested live results need to restore source order.
    return this.visible ??= Array.from(this.live.keys()).sort((a, b) => this.order.get(a)! - this.order.get(b)!);
  }
}


/** Only an explicitly enumerating grammar observes every pair. */
const exhaustive: HpsgDaughterRelation = {
  left: () => 0, right: () => 0, admits: () => true
};

/** Check registration before a lexical closure can consume nominations
 * or discharge the goal. Gap-sensitive equations still bind after lexing. */
export function requireDaughterDeclaration<C>(rule: HpsgPhraseRule<C>): void {
  if (rule.admission === "exhaustive") return;
  if (rule.admission !== "join" && rule.admission !== "selected" ||
      typeof rule.daughterPorts !== "function" || typeof rule.daughterRelation !== "function" ||
      (rule.admission === "selected" ? typeof rule.selectedDaughters !== "function" : !!rule.selectedDaughters))
    throw new TypeError("Incomplete daughter admission for " + rule.id);
}

/** Compile once per rule and lexical context. Both execution orders use
 * the same conjuncts, including alternative membership on staged inputs. */
export function compileDaughterPlan<TContext>(
  rule: HpsgPhraseRule<TContext>, context: TContext, gaps?: ReadonlyMap<number, number>,
  alternatives?: ReturnType<typeof daughterAlternatives>
): CompiledDaughterPlan {
  requireDaughterDeclaration(rule);
  const ports = rule.daughterPorts?.(context);
  const deductions = new Deductions();
  const declared = rule.daughterRelation?.(context, gaps);
  const keys = rule.daughterKeys;
  const union = alternatives ?? (keys && keys.length !== 1 ? daughterAlternatives(keys) : undefined);
  if (rule.admission !== "exhaustive" &&
      (typeof ports?.left !== "function" || typeof ports.right !== "function" ||
       !declared || !("admits" in declared) && !declared.length)) {
    throw new TypeError("Incomplete daughter admission for " + rule.id);
  }
  const equations = declared ? ("admits" in declared ? [declared] : declared) : [exhaustive];
  // Chart rows preselect their sole alternative. A named pair must
  // establish that same alternative at the invocation itself.
  const named = !union && keys ? daughterAlternatives(keys) : undefined;
  const views = new WeakMap<CompiledDaughterPlan, {
    semantic?: DaughterRelationIndex<Operand>; ordinal?: DaughterRelationIndex<Operand>;
  }>();
  const constraint = rule.restricted;
  const resultOf = (producer: object) => (producer as HpsgRestrictedProduction<TContext>).resultPort;
  const query = rule.currentQuery?.(context);
  const currentQuery: HpsgCurrentDaughterQuery | undefined = query && {
    ...query,
    project(producer, active, value, start, end, inputs) {
      const result = resultOf(producer);
      const state = result?.state(context, active, start, end);
      return state && result ? query.project(result.production, state, value, start, end, inputs) :
        query.project(producer, active, value, start, end, inputs);
    }
  };
  const finalEquations = !declared ? [union ?? exhaustive] : union ? [...equations, union] : equations;
  const plan: CompiledDaughterPlan = {
    production: rule.admission === "exhaustive" ? undefined : rule,
    currentQuery,
    constraint: constraint && {
      production: constraint,
      publishedCurrent: constraint.resultPort && ((operation, selected) =>
        operation === constraint.resultPort!.currentOperation ? constraint.resultPort!.current(context, selected) : undefined),
      nativePayload: constraint.nativePayload?.(context, ports, finalEquations),
      classify(sign, identity, rankFeatureLimit, sharedSources) {
        return constraint.classify(context, sign, identity, rankFeatureLimit, sharedSources);
      },
      compose(left, right, start, split, end, packed) {
        return constraint.compose(context, left, right, start, split, end, packed);
      },
      project: constraint.project && ((producer, active, start, end, inputs) => {
        const result = resultOf(producer), state = result?.state(context, active, start, end);
        if (state && result) return constraint === result.production ? state :
          constraint.project!(context, result.production, state, start, end, inputs);
        return constraint.project!(context, producer, active, start, end, inputs);
      }),
      constructedRoles: constraint.constructedRoles && ((producer, state, end) => {
        const result = resultOf(producer);
        return constraint.constructedRoles!(context, result?.production ?? producer, result ? undefined : state, end);
      })
    },
    equations: finalEquations, named, ports, deductions,
    combine(left, right, acceptMother, observation = "port") {
      if (observation !== "port" && observation !== "ordinal")
        throw new TypeError("Missing daughter observation for " + rule.id);
      const receiver = this ?? plan;
      let readers = views.get(receiver);
      if (!readers) views.set(receiver, readers = {});
      const lookup = observation === "ordinal"
        ? readers.ordinal ??= new DaughterRelationIndex(receiver, "ordinal")
        : readers.semantic ??= new DaughterRelationIndex(receiver);
      return lookup.combine(left, right, acceptMother);
    }
  };
  const publish: DaughterPublication = (left, right, acceptance, deduction, checkedGuard) =>
    rule.combine(context, left, right, acceptance, deduction, checkedGuard);
  invocations.set(plan.combine, {
    publish,
    combine(lookup, left, right, acceptMother, checkedGuard) {
      if (rule.left && !HPSG_TYPE_SYSTEM.isSubtype(left.type, rule.left) ||
          rule.right && !HPSG_TYPE_SYSTEM.isSubtype(right.type, rule.right)) return;
      if (rule.selectedDaughters && !rule.selectedDaughters(context, left).some(span =>
          span.start === right.span.start && span.end === right.span.end)) return;
      if (lookup.admits(left, right))
        return publish(left, right, acceptMother, lookup.deduction(left, right), checkedGuard);
    }
  });
  return plan;
}

type Binding = (Term | null)[];

/** One positive role declaration serves concrete daughter admission and
 * pre-source indexing. The latter can include a bit before its evidence
 * exists, but cannot exclude any bit that the concrete operand can emit. */
export function daughterRoleMask<T>(fixed: number, ...slots: readonly (readonly [number, (source: T) => boolean])[]) {
  let possible = fixed;
  for (const slot of slots) possible |= slot[0];
  return {
    possible,
    read(source: T): number {
      let result = fixed;
      for (const slot of slots) if (slot[1](source)) result |= slot[0];
      return result;
    }
  };
}

export function overlapKeys(term: Term, _left: boolean, emit: (key: Term) => void): void {
  let bits = term as number;
  while (bits) {
    emit(bits & -bits);
    bits &= bits - 1;
  }
}

interface Group<T> {
  terms: Binding;
  entries: T[];
  /** Original source range and its discontinuities. Contiguous groups
   * need no position array; projected tuples have no source position. */
  sourceStart?: number;
  sourceGaps?: { source: number; at: number }[];
  order: number;
  seen: number;
}
interface Prefix<T> extends Map<Term | null, Prefix<T> | Group<T>> {}
type Column<T> = Map<Term, Group<T>[]>;
interface TupleIndex<T> {
  through: number;
  size: number;
  // A support replacement stays in the same relation leaf. The tuple
  // and its accepted or rejected status belong to the exposed port.
  leaves?: WeakMap<object, Group<T>>;
  root: Prefix<T>;
}
interface Boundary<T> extends TupleIndex<T> {
  first?: Partition<T>;
  others?: Map<string, Partition<T>>;
}
interface Partition<T> {
  groups: Group<T>[];
  complete?: Posting<T>;
  projections?: Map<string, Projection<T>>;
}
interface Projection<T> extends TupleIndex<Group<T>> {
  posting: Posting<Group<T>>;
}
interface Joint<T> extends TupleIndex<Group<T>> {
  axes: number[];
}
interface Posting<T> {
  joint?: Joint<T>;
  planned?: number;
  groups: Group<T>[];
  demand: Binding;
  matches: Group<T>[];
  columns?: Column<T>[];
  rejected: Group<T>[][];
  filter?: number | number[];
  generation: number;
}

// Partition only the observed combinations of bound columns. A term
// change cannot reopen an unrelated posting whose projection omits it,
// even when another group at the same boundary binds that column.
function sameColumns(a: Binding, b: Binding) {
  for (let i = 0; i < a.length; i++) if ((a[i] === null) !== (b[i] === null)) return false;
  return true;
}

function missingColumns(terms: Binding): string {
  let key = "";
  for (let i = 0; i < terms.length; i++) if (terms[i] === null) key += i + ",";
  return key;
}
function sameBinding<T>(posting: Posting<T>, demand: Binding): boolean {
  const prior = posting.demand;
  if (prior !== demand) for (let i = 0; i < prior.length; i++)
    if (prior[i] !== demand[i] && posting.groups[0].terms[i] !== null) return false;
  return true;
}

/** Partition once by the observed tuple, independently of the order of
 * demands. Every live occurrence belongs to just one leaf per boundary. */
function append<T>(posting: TupleIndex<T>, terms: Binding, entry: T,
  port?: object, position?: number): Group<T> | undefined {
  let prefix = posting.root;
  const last = terms.length - 1;
  for (let i = 0; i < last; i++) {
    const key = terms[i];
    let next = prefix.get(key) as Prefix<T> | undefined;
    if (!next) prefix.set(key, next = new Map());
    prefix = next;
  }
  const key = terms[last];
  const existing = prefix.get(key) as Group<T> | undefined;
  const group = existing ?? { terms, entries: [], order: posting.size++, seen: 0 };
  group.entries.push(entry);
  if (position !== undefined) recordSourcePosition(group, position);
  if (port) (posting.leaves ??= new WeakMap()).set(port, group);
  if (existing) return;
  prefix.set(key, group);
  return group;
}

function indexGroup<T>(columns: Column<T>[], relations: readonly HpsgDaughterRelation[], left: boolean,
  group: Group<T>) {
  for (let i = 0; i < relations.length; i++) {
    const relation = relations[i], column = columns[i], term = group.terms[i];
    if (term === null) continue;
    const insert = (key: Term) => {
      const rows = column.get(key);
      if (!rows) column.set(key, [group]);
      else if (rows[rows.length - 1] !== group) rows.push(group);
    };
    if (!relation.keys) insert(term);
    else relation.keys(term, left, insert);
  }
}

/** Shared typed constraints are conjuncts, never independent branches.
 * A projected key supplies a necessary incidence only. All surviving
 * tuples must also satisfy every observed exact relation. */
export class DaughterRelationIndex<T extends Operand> {
  private readonly primary?: HpsgDaughterRelation;
  private readonly named?: HpsgDaughterRelation;
  private readonly relations: readonly HpsgDaughterRelation[];
  private readonly left: WeakMap<object, Binding>;
  private readonly right: WeakMap<object, Binding>;
  private readonly starts = new WeakMap<T[], Boundary<T>>();
  private readonly ends = new WeakMap<T[], Boundary<T>>();

  private readonly ports?: HpsgDaughterPorts;
  private readonly nativePayload?: HpsgNativePayload<object>;
  private readonly deductions: Deductions;
  private readonly decisions: TermMap<TermMap<boolean>>[];
  private readonly axes?: PortAxes;
  private readonly supports = [new WeakMap<object, WeakMap<object, DaughterFactor<T>>>(),
    new WeakMap<object, WeakMap<object, DaughterFactor<T>>>()];
  private readonly rows = [new WeakMap<T[], PortRow<T>>(), new WeakMap<T[], PortRow<T>>()];

  private readonly invoke?: DaughterInvocation["combine"];

  constructor(plan: CompiledDaughterPlan | HpsgDaughterRelation | readonly HpsgDaughterRelation[],
    observation: "port" | "ordinal" = "port") {
    if (observation !== "port" && observation !== "ordinal")
      throw new TypeError("Missing daughter observation");
    this.deductions = "equations" in plan ? plan.deductions : new Deductions();
    if ("equations" in plan) {
      this.relations = plan.equations;
      this.named = plan.named;
      if (plan.production) this.primary = this.relations[0];
      this.ports = observation === "ordinal" ? undefined : plan.ports;
      this.nativePayload = plan.constraint?.nativePayload;
      const invocation = invocations.get(plan.combine);
      if (invocation) {
        this.invoke = invocation.combine;
        chartPublications.set(this, (left, right, acceptance, deduction) => {
          if (this.deductions.get(this.port(left, true), this.port(right, false)) !== deduction)
            throw new TypeError("Chart daughter deduction belongs to a different compiled source pair");
          return invocation.publish(left, right, acceptance, deduction);
        });
      }
    } else this.relations = "admits" in plan ? [plan] : plan;
    const facts = this.deductions.observations(this.relations, !!this.primary);
    this.left = facts.left;
    this.right = facts.right;
    this.decisions = facts.decisions;
    this.axes = this.ports && facts.ports(this.ports);
  }

  port(input: HpsgSign | T, left: boolean): object {
    const native = this.nativePayload, payload = daughterPayload(input, native);
    const identity = daughterIdentity(input, native);
    if (!this.ports) return identity;
    // The chart may refine the compiled ports with original signed obligations.
    // Observe the final receiving namespace, including that same refinement.
    if (payload !== undefined && !this.ports.source) throw new TypeError("Missing native daughter port observer");
    const axis = this.axes![left ? 0 : 1];
    const known = axis.get(identity);
    if (known) return known;
    if (this.primary?.keys) {
      const term = this.primaryTerm(input, left);
      let inhabited = false;
      this.primary.keys(term, left, () => { inhabited = true; });
      if (!inhabited) {
        axis.set(identity, emptyDaughterPort);
        return emptyDaughterPort;
      }
    }
    const sign = payload === undefined ? daughterSign(input) : undefined;
    const key = payload !== undefined ? this.ports.source!(payload, left)
      : left ? this.ports.left(sign!) : this.ports.right(sign!);
    axis.set(identity, key);
    return key;
  }

  /** A checked guard belongs to this caller's current pair. Forward
   * that existing witness without retaining it for any later call. */
  combine(left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance,
    checkedGuard?: CheckedGuard): HpsgSign | undefined {
    if (!this.invoke) throw new TypeError("Missing compiled daughter invocation");
    return this.invoke(this, left, right, acceptMother, checkedGuard);
  }

  deduction(left: HpsgSign | T, right: HpsgSign | T): HpsgDaughterDeduction {
    return this.deductions.bind(this.port(left, true), this.port(right, false), this.ports?.meaning);
  }

  factor(entry: T, left: boolean, scope: object = this): DaughterFactor<T> {
    const axis = this.supports[left ? 0 : 1];
    let domain = axis.get(scope);
    if (!domain) axis.set(scope, domain = new WeakMap());
    const key = this.port(entry, left);
    let state = domain.get(key);
    if (!state) domain.set(key, state = new DaughterFactor<T>(key));
    state.retain(entry);
    return state;
  }

  // Classify new support once, before lookup by any fixed operand.
  // A later support of an existing state never becomes a new partner.
  // Retirement publishes a fresh ordered view for subsequent readers.
  // Earlier obligations keep their original immutable prefixes.
  operands(entries: T[], left: boolean): T[] {
    return this.operandRow(entries, left, entries.length).read();
  }

  private operandRow(entries: T[], left: boolean, through: number): PortRow<T> {
    const rows = this.rows[left ? 0 : 1];
    let row = rows.get(entries);
    if (!row) rows.set(entries, row = new PortRow<T>());
    while (row.through < through) {
      const at = row.through++, entry = entries[at];
      if (!active(entry)) continue;
      const state = this.factor(entry, left, row);
      if (row.order.has(entry)) continue;
      row.order.set(entry, at);
      if (state.current() === entry) row.expose(entry, state);
    }
    return row;
  }

  // Port publication needs only the necessary primary incidence. Fill
  // secondary observations only when a complete binding is requested.
  private primaryTerm(input: HpsgSign | T, left: boolean): Term {
    const native = this.nativePayload, payload = daughterPayload(input, native);
    if (payload !== undefined && !native?.term) throw new TypeError("Missing native daughter term observer");
    const identity = daughterIdentity(input, native);
    const cache = left ? this.left : this.right;
    const known = cache.get(identity);
    if (known) return known[0]!;
    const relation = this.primary!, sign = payload === undefined ? daughterSign(input) : undefined;
    const term = payload !== undefined ? native!.term!(payload, relation, left)
      : left ? relation.left(sign!) : relation.right(sign!);
    if (term == null) throw new TypeError("Missing primary daughter term");
    cache.set(identity, [term]);
    return term;
  }

  private project(input: HpsgSign | T, left: boolean): Binding {
    const native = this.nativePayload, payload = daughterPayload(input, native);
    if (payload !== undefined && !native?.term) throw new TypeError("Missing native daughter term observer");
    const identity = daughterIdentity(input, native), sign = payload === undefined ? daughterSign(input) : undefined;
    const cache = left ? this.left : this.right;
    const known = cache.get(identity);
    if (known?.length === this.relations.length) return known;
    const terms: Binding = known ?? [];
    for (let i = terms.length; i < this.relations.length; i++) {
      const relation = this.relations[i];
      const term = payload !== undefined ? native!.term!(payload, relation, left)
        : left ? relation.left(sign!) : relation.right(sign!);
      if (term == null && relation === this.primary) throw new TypeError("Missing primary daughter term");
      terms.push(term ?? null);
    }
    if (!known) cache.set(identity, terms);
    return terms;
  }

  // The declared equation sees exactly these two immutable projected
  // terms. Selection and named invocation share its result. Current
  // guards, witnesses and mother acceptance remain outside this table.
  private admitsTerms(axis: number, left: Term, right: Term): boolean {
    const leftKey = left === 0 && 1 / left < 0 ? negativeZero : left;
    const rightKey = right === 0 && 1 / right < 0 ? negativeZero : right;
    const table = this.decisions[axis] ??= new TermMap<TermMap<boolean>>();
    let row = table.get(leftKey);
    const known = row?.get(rightKey);
    if (known !== undefined) return known;
    const accepted = this.relations[axis].admits(left, right);
    if (!row) table.set(leftKey, row = new TermMap<boolean>());
    row.set(rightKey, accepted);
    return accepted;
  }

  private rejection(left: Binding, right: Binding): number {
    for (let i = 0; i < this.relations.length; i++) {
      const a = left[i], b = right[i];
      if (a !== null && b !== null && !this.admitsTerms(i, a, b)) return i;
    }
    return -1;
  }

  private namedTerm(input: HpsgSign | T, left: boolean): Term {
    const native = this.nativePayload, payload = daughterPayload(input, native), named = this.named!;
    if (payload !== undefined) {
      if (!native?.term) throw new TypeError("Missing native daughter alternative observer");
      const term = native.term(payload, named, left);
      if (term === undefined) throw new TypeError("Missing native daughter alternative term");
      return term;
    }
    const sign = daughterSign(input), term = left ? named.left(sign) : named.right(sign);
    if (term === undefined) throw new TypeError("Missing original daughter alternative term");
    return term;
  }

  admits(left: HpsgSign | T, right: HpsgSign | T): boolean {
    // Named ordinary invocation and actual native Work enter this same
    // alternative before any remaining equation is observed.
    if (this.named && !this.named.admits(this.namedTerm(left, true), this.namedTerm(right, false))) return false;
    return this.rejection(this.project(left, true), this.project(right, false)) < 0;
  }

  private classify<U>(posting: Posting<U>, group: Group<U>, onLeft: boolean, terms: Binding) {
    const axis = onLeft ? this.rejection(group.terms, terms) : this.rejection(terms, group.terms);
    if (axis < 0) posting.matches.push(group);
    else (posting.rejected[axis] ??= []).push(group);
  }

  // A selective conjunction may have no selective column. Bind the
  // most repeated terms first, following only prefixes actually present
  // in the boundary. Overlap keys alone do not imply equal observations.
  private joint<U>(posting: Posting<U>, onLeft: boolean, terms: Binding, width: number) {
    const { groups, columns } = posting;
    let view = posting.joint;
    // A growing boundary can change which columns repeat. Replan
    // after geometric growth so the total indexing work stays linear.
    if (!posting.planned || groups.length >= 2 * posting.planned) {
      posting.planned = groups.length;
      posting.joint = undefined;
      const axes: number[] = [], counts: number[] = [];
      for (let i = 0; i < terms.length; i++) {
        const column = columns![i];
        if (!column) continue;
        let count = column.size;
        if (this.relations[i].keys) {
          const values = new Set<Term>();
          for (const group of groups) values.add(group.terms[i]!);
          count = values.size;
        }
        if (count < groups.length) { axes.push(i); counts[i] = count; }
      }
      if (axes.length < 2) return;
      axes.sort((a, b) => counts[a] - counts[b]);
      view = posting.joint = { axes, through: 0, size: 0, root: new Map() };
    }
    if (!view) return;
    const { axes, root } = view;
    while (view.through < groups.length) {
      const group = groups[view.through++], key: Binding = [];
      for (const i of axes) key.push(group.terms[i]);
      append(view, key, group);
    }
    const lists: Group<U>[][] = [];
    let size = 0;
    const visit = (node: Prefix<Group<U>>, depth: number): boolean => {
      const axis = axes[depth], term = terms[axis]!;
      for (const [other, prefix] of node) {
        if (!(onLeft ? this.admitsTerms(axis, other!, term) : this.admitsTerms(axis, term, other!))) continue;
        if (depth + 1 < axes.length) {
          if (!visit(prefix as Prefix<Group<U>>, depth + 1)) return false;
        } else {
          const entries = (prefix as Group<Group<U>>).entries;
          size += entries.length;
          if (size >= width) return false;
          lists.push(entries);
        }
      }
      return true;
    };
    if (visit(root, 0)) return { lists, size, axes };
  }

  private reselect<U>(posting: Posting<U>, onLeft: boolean, terms: Binding) {
    const { groups, matches } = posting;
    if (groups.length < 2) {
      matches.length = 0;
      if (posting.rejected.length) posting.rejected = [];
      if (groups.length) this.classify(posting, groups[0], onLeft, terms);
      return;
    }
    let best: Group<U>[][] | undefined, width = groups.length, filter: number | number[] | undefined;
    // A rejected tuple stays rejected while its blocking argument is
    // unchanged. Groups outside a selected posting are blocked by that
    // posting's own column, without storing those groups a second time.
    const prior = posting.demand, previous = posting.filter;
    let retained = true;
    if (typeof previous === "number") retained = terms[previous] === prior[previous];
    else if (previous) for (const i of previous) if (terms[i] !== prior[i]) { retained = false; break; }
    if (retained) {
      width = matches.length;
      for (let i = 0; i < terms.length; i++) if (terms[i] !== prior[i])
        width += posting.rejected[i]?.length ?? 0;
    }
    if (!width) return;
    if (!posting.columns) {
      posting.columns = [];
      for (let i = 0; i < terms.length; i++)
        if (groups[0].terms[i] !== null) posting.columns[i] = new Map();
      for (const group of groups) indexGroup(posting.columns, this.relations, onLeft, group);
    }
    for (let i = 0; i < terms.length && width; i++) {
      const term = terms[i], relation = this.relations[i], column = posting.columns[i];
      if (term === null || !relation.keys || !column) continue;
      const lists: Group<U>[][] = [];
      let size = 0;
      const consider = (key: Term) => {
        const list = column.get(key);
        if (list) { lists.push(list); size += list.length; }
      };
      relation.keys(term, !onLeft, consider);
      if (size < width) { best = lists; width = size; filter = i; }
    }
    // Joint binding only saves work beyond the observed live output.
    // A fully admitted posting still needs to deliver all its supports.
    if (posting.columns.length > 2 && width > 2 && matches.length < width) {
      const joint = this.joint(posting, onLeft, terms, width);
      if (joint) { best = joint.lists; width = joint.size; filter = joint.axes; }
    }
    // An exact relation without overlap keys can still have very few
    // observed values. Test those values once, before crossing each
    // with every unrelated component of its binding. A narrower key
    // posting always bounds this search. Missing projections stay live.
    for (let i = 0; i < terms.length && width > 1; i++) {
      const term = terms[i], relation = this.relations[i], column = posting.columns[i];
      if (term === null || relation.keys || !column || column.size >= width) continue;
      const lists: Group<U>[][] = [];
      let size = 0;
      for (const [other, list] of column) {
        if (!(onLeft ? this.admitsTerms(i, other, term) : this.admitsTerms(i, term, other))) continue;
        lists.push(list);
        size += list.length;
        if (size >= width) break;
      }
      if (size < width) { best = lists; width = size; filter = i; }
    }
    if (best || width === groups.length) {
      posting.filter = filter;
      if (posting.rejected.length) posting.rejected = [];
      matches.length = 0;
      if (!best || best.length === 1) {
        const candidates = best ? best[0] : groups;
        for (let i = 0; i < candidates.length; i++) this.classify(posting, candidates[i], onLeft, terms);
        return;
      }
    } else {
      best = [matches.slice()];
      matches.length = 0;
      for (let i = 0; i < terms.length; i++) if (terms[i] !== prior[i] && posting.rejected[i]?.length) {
        best.push(posting.rejected[i]);
        posting.rejected[i] = [];
      }
    }
    const generation = ++posting.generation;
    for (const list of best) for (const group of list) {
      if (group.seen === generation) continue;
      group.seen = generation;
      this.classify(posting, group, onLeft, terms);
    }
    if (best.length > 1 && matches.length > 1) matches.sort((a, b) => a.order - b.order);
  }

  private insert<U>(posting: Posting<U>, group: Group<U>, left: boolean) {
    posting.groups.push(group);
    if (posting.columns) indexGroup(posting.columns, this.relations, left, group);
    this.classify(posting, group, left, posting.demand);
  }

  private matches(row: Partition<T>, left: boolean, terms: Binding): Group<T>[] {
    if (row.groups.length > 1) {
      const shape = row.groups[0].terms;
      let omitted = "", observed = false;
      for (let i = 0; i < terms.length; i++) if (shape[i] !== null) {
        if (terms[i] === null) omitted += i + ",";
        else observed = true;
      }
      if (!observed) return row.groups;
      if (omitted) return this.projectedMatches(row, left, terms, omitted);
    }
    const posting = row.complete ??= { groups: [], demand: terms, matches: [], rejected: [], generation: 0 };
    this.refresh(posting, left, terms);
    for (let i = posting.groups.length; i < row.groups.length; i++) this.insert(posting, row.groups[i], left);
    return posting.matches;
  }

  private refresh<U>(posting: Posting<U>, left: boolean, terms: Binding) {
    if (!sameBinding(posting, terms)) {
      this.reselect(posting, left, terms);
      posting.demand = terms;
    }
  }

  private projectedMatches(row: Partition<T>, left: boolean, terms: Binding, omitted: string): Group<T>[] {
    // Only equations with two values distinguish partners. Project
    // once per observed set of equations, keeping the original leaves
    // for later, more specific demands and for support replacement.
    let view = row.projections?.get(omitted);
    if (!view) {
      view = { through: 0, size: 0, root: new Map(),
        posting: { groups: [], demand: terms, matches: [], rejected: [], generation: 0 } };
      (row.projections ??= new Map()).set(omitted, view);
    }
    const { posting } = view;
    this.refresh(posting, left, terms);
    const { matches } = posting;
    while (view.through < row.groups.length) {
      const group = row.groups[view.through++], shared = group.terms.slice();
      for (let i = 0; i < terms.length; i++) if (terms[i] === null) shared[i] = null;
      const tuple = append(view, shared, group);
      if (tuple) this.insert(view.posting, tuple, left);
    }
    if (!matches.length) return [];
    if (matches.length === view.size) return row.groups;
    if (matches.length === 1) return matches[0].entries;
    const result: Group<T>[] = [];
    for (const tuple of matches) for (const group of tuple.entries) result.push(group);
    return result.sort((a, b) => a.order - b.order);
  }

  /** Delivers original posting groups and their licensed prefix lengths.
   * through is an exclusive index in the original append-only source. */
  select(input: HpsgSign | T, neighborsOnLeft: boolean, entries: T[],
    deliver: (group: T[], licensedThrough: number) => void, through = entries.length): void {
    if (through < 0 || through > entries.length || !Number.isInteger(through))
      throw new RangeError("Invalid daughter source prefix");
    if (!through) return;
    // A bound pair needs no posting state. This is also the interface
    // used when the forest has already selected both daughters.
    if (entries.length === 1) {
      if (!active(entries[0])) return;
      const other = entries[0];
      if (neighborsOnLeft ? this.admits(other, input) : this.admits(input, other)) deliver(entries, 1);
      return;
    }
    // Key the index by the append-only source boundary. Replacing one
    // visible witness cannot invalidate a different tuple's admission.
    const terms = this.project(input, !neighborsOnLeft);
    const postings = neighborsOnLeft ? this.ends : this.starts;
    let row = postings.get(entries);
    if (!row) {
      row = { through: 0, size: 0, root: new Map() };
      postings.set(entries, row);
    }
    while (row.through < through) {
      const position = row.through++, entry = entries[position], neighbor = entry;
      if (!active(entry)) continue;
      const port = this.ports && this.port(neighbor, neighborsOnLeft);
      const leaf = port && row.leaves?.get(port);
      if (leaf) {
        leaf.entries.push(entry);
        recordSourcePosition(leaf, position);
        continue;
      }
      const binding = this.project(neighbor, neighborsOnLeft);
      const group = append(row, binding, entry, port, position);
      if (!group) continue;
      let posting = row.first, shape: string | undefined;
      if (posting && !sameColumns(binding, posting.groups[0].terms)) {
        shape = missingColumns(binding);
        posting = row.others?.get(shape);
      }
      if (!posting) {
        posting = { groups: [] };
        if (shape === undefined) row.first = posting;
        else (row.others ??= new Map()).set(shape, posting);
      }
      posting.groups.push(group);
    }
    if (!row.first) return;
    let matched = this.matches(row.first, neighborsOnLeft, terms);
    if (row.others) {
      let multiple: Group<T>[] | undefined;
      for (const other of row.others.values()) {
        const matches = this.matches(other, neighborsOnLeft, terms);
        if (!matches.length) continue;
        if (!matched.length) matched = matches;
        else {
          multiple ??= matched.slice();
          for (const group of matches) multiple.push(group);
        }
      }
      if (multiple) matched = multiple.length === row.size ? multiple : multiple.sort((a, b) => a.order - b.order);
    }
    if (!matched.length) return;
    // Preserve insertion order across interleaved groups only after
    // every distinct tuple has passed the construction's equations.
    const emit = (source: T[], end: number) => {
      if (!end) return;
      if (!this.ports) { deliver(source, end); return; }
      const indexed = this.operandRow(source, neighborsOnLeft, end);
      const visible = indexed.read();
      const count = indexed.through === end ? visible.length :
        postingPrefix(visible, end, entry => indexed.order.get(entry)!);
      if (count) deliver(visible, count);
    };
    if (matched.length === row.size) emit(entries, through);
    else for (const group of matched) {
      const end = through === row.through ? group.entries.length : groupPrefix(group, through);
      if (!end) break;
      emit(group.entries, end);
    }
  }
}

function recordSourcePosition<T>(group: Group<T>, source: number): void {
  const at = group.entries.length - 1;
  if (at === 0) { group.sourceStart = source; return; }
  const gaps = group.sourceGaps, last = gaps?.[gaps.length - 1];
  const expected = last ? last.source + at - last.at : group.sourceStart! + at;
  if (source !== expected) (group.sourceGaps ??= []).push({ source, at });
}

function groupPrefix<T>(group: Group<T>, through: number): number {
  const start = group.sourceStart!;
  if (through <= start) return 0;
  const gaps = group.sourceGaps;
  if (!gaps) return Math.min(group.entries.length, through - start);
  const cut = postingPrefix(gaps, through, gap => gap.source);
  const last = gaps[cut - 1];
  const end = gaps[cut]?.at ?? group.entries.length;
  return Math.min(end, last ? last.at + through - last.source : through - start);
}

function postingPrefix<T>(ordered: readonly T[], through: number, position: (item: T) => number): number {
  let low = 0, high = ordered.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (position(ordered[mid]) < through) low = mid + 1;
    else high = mid;
  }
  return low;
}

interface ChoiceSet {
  next?: Map<number, ChoiceSet>;
  ids?: number[];
}

/** The alternatives of one rule are a union. A sign can support several
 * alternatives at once, but a matching pair is still one deduction. */
export function daughterAlternatives(choices: readonly HpsgPhraseDaughterKeys[]) {
  const root: ChoiceSet = {};
  function intern(ids: number[]): number[] {
    let state = root;
    for (const i of ids) {
      const next: Map<number, ChoiceSet> = state.next ??= new Map();
      let child = next.get(i);
      if (!child) next.set(i, child = {});
      state = child;
    }
    return state.ids ??= ids;
  }
  const nativeSeen = [new WeakMap<object, number[]>(), new WeakMap<object, number[]>()];
  function sourceTerm(payload: object, left: boolean): number[] {
    const seen = nativeSeen[left ? 0 : 1], known = seen.get(payload);
    if (known) return known;
    const ids: number[] = [];
    for (let i = 0; i < choices.length; i++) {
      const source = choices[i].source;
      if (!source) throw new TypeError("Missing native daughter alternative observer");
      if (source(payload, left)) ids.push(i);
    }
    const result = intern(ids);
    seen.set(payload, result);
    return result;
  }
  function projection(side: "left" | "right") {
    const seen = new WeakMap<HpsgSign, number[]>();
    const plain: number[] = [];
    const keyed = new Map<HpsgDaughterValueKey["read"], Map<HpsgDaughterKeyValue, number[]>>();
    const tests = new Map<(sign: HpsgSign) => boolean, number>();
    const slots: number[] = [];
    for (let i = 0; i < choices.length; i++) {
      const choice = choices[i], test = choice[side];
      const value = side === "left" ? choice.leftValue : choice.rightValue;
      if (value) {
        let bucket = keyed.get(value.read);
        if (!bucket) keyed.set(value.read, bucket = new Map());
        const list = bucket.get(value.equals);
        if (!list) bucket.set(value.equals, [i]);
        else list.push(i);
      } else plain.push(i);
      if (!test) { slots.push(-1); continue; }
      let slot = tests.get(test);
      if (slot === undefined) tests.set(test, slot = tests.size);
      slots.push(slot);
    }
    return (sign: HpsgSign) => {
      const prior = seen.get(sign);
      if (prior) return prior;
      const matched: boolean[] = [], ids: number[] = [];
      function include(indices: number[]) {
        for (const i of indices) {
          const slot = slots[i];
          if (slot < 0 || (matched[slot] ??= choices[i][side]!(sign))) ids.push(i);
        }
      }
      include(plain);
      for (const [read, values] of keyed) {
        const value = read(sign), hits = value === undefined ? undefined : values.get(value);
        if (hits) include(hits);
      }
      if (keyed.size && ids.length > 1) ids.sort((a, b) => a - b);
      const result = intern(ids);
      seen.set(sign, result);
      return result;
    };
  }
  return {
    left: projection("left"), right: projection("right"), sourceTerm,
    keys(term: Term, _left: boolean, emit: (key: Term) => void) {
      for (const i of term as number[]) emit(i);
    },
    admits(left: Term, right: Term) {
      const a = left as number[], b = right as number[];
      let i = 0, j = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) return true;
        if (a[i] < b[j]) i++;
        else j++;
      }
      return false;
    }
  };
}

const namedDaughterPlans = new WeakMap<object, WeakMap<object, CompiledDaughterPlan>>();

/** Even a caller that already holds both daughters uses the source rule's
 * compiled admission. A named pair is not permission to invoke the raw
 * constructor or to forget an outstanding registered port. */
export function registeredNativeDaughter<C extends object>(rule: HpsgPhraseRule<C>, context: C,
  left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance): HpsgSign | undefined {
  let rules = namedDaughterPlans.get(context);
  if (!rules) namedDaughterPlans.set(context, rules = new WeakMap());
  let plan = rules.get(rule);
  if (!plan) {
    plan = compileDaughterPlan(rule, context);
    rules.set(rule, plan);
  }
  return plan.combine(left, right, acceptMother, "ordinal");
}


/** The ordinary chart has already admitted the actual pair. Consume its
 * bound index and deduction without selecting another producer or lexical
 * context, or repeating the index's source and lifecycle observations. */
export function publishAdmittedChartDaughter<T extends Operand>(index: DaughterRelationIndex<T>,
  left: HpsgSign, right: HpsgSign, acceptance: HpsgMotherAcceptance,
  deduction: HpsgDaughterDeduction): HpsgSign | undefined {
  const publish = chartPublications.get(index);
  if (!publish) throw new TypeError("Missing original compiled chart daughter publication");
  return publish(left, right, acceptance, deduction);
}

/** An original lexical nomination binds exactly two actual constituents.
 * It is not registered as a chart lookup and has no competing posting. */
export function publishNominatedDaughter<C>(rule: HpsgNominatedRule<C>, context: C,
  left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
  if (rule.admission !== "nominated") throw new TypeError("Expected a bound nomination: " + rule.id);
  return rule.combine(context, left, right);
}

/** Context-specific restrictions may wrap the original producer with narrower
 * ports. Compare its identity without handing the raw constructor to callers. */
export interface HpsgProductionIdentity { readonly id: string; readonly combine: unknown }
export function sameRegisteredDaughterProduction(a: HpsgProductionIdentity, b: HpsgProductionIdentity): boolean {
  return a === b || a.id === b.id && a.combine === b.combine;
}
