/** Actual declarations in caller order. Several configured spellings can
 * normalize to one key. Keep the first declaration for each spelling. */
export interface DeclaredSurfaceRow<T> {
  surface: string;
  input: T;
  ordinal: number;
}

export class DeclaredSurfacePostings<T> {
  readonly exact = new Map<string, DeclaredSurfaceRow<T>>();
  readonly maxLead = new Map<string, number>();
  readonly maxEnd = new Map<string, number>();

  /** A saved code can contribute to the span bound without being a lexical
   * Action alias. Callers supply a row only for a directly matchable form. */
  add(term: string, row?: DeclaredSurfaceRow<T>): void {
    if (row && !this.exact.has(term)) this.exact.set(term, row);
    if (!term) return;
    const words = term.split(" "), first = words[0], last = words[words.length - 1];
    if (words.length > (this.maxLead.get(first) ?? 0)) this.maxLead.set(first, words.length);
    if (words.length > (this.maxEnd.get(last) ?? 0)) this.maxEnd.set(last, words.length);
  }
}

/** An authored single word may span several contiguous lexer tokens.
 * Only exact declared endings extend the candidate range. */
export class CompactSurfaceTrie {
  terminal = false;
  spelling?:string;
  private children?: Map<string, CompactSurfaceTrie>;

  add(term: string): void {
    if (!term || term.indexOf(" ") >= 0) return;
    let node: CompactSurfaceTrie = this;
    for (let i = 0; i < term.length; i++) {
      const children: Map<string, CompactSurfaceTrie> = node.children ??= new Map();
      let child = children.get(term[i]);
      if (!child) {
        child = new CompactSurfaceTrie();
        children.set(term[i], child);
      }
      node = child;
    }
    node.terminal = true;
    node.spelling=term;
  }

  step(text: string): CompactSurfaceTrie | undefined {
    let node: CompactSurfaceTrie | undefined = this;
    for (let i = 0; node && i < text.length; i++) node = node.children?.get(text[i]);
    return node;
  }
}


/** Read an authored suffix one reachable word at a time. */
export class DeclaredWordSuffix {
  private complete = false;
  private next?: Map<string, DeclaredWordSuffix>;

  add(surface: string): void {
    if (!surface) return;
    const words = surface.split(" ");
    let node: DeclaredWordSuffix = this;
    for (let i = words.length - 1; i >= 0; i--) {
      const edges: Map<string, DeclaredWordSuffix> = node.next ??= new Map();
      let child = edges.get(words[i]);
      if (!child) edges.set(words[i], child = new DeclaredWordSuffix());
      node = child;
    }
    node.complete = true;
  }

  longest(start: number, end: number, keyAt: (index: number) => string): number | undefined {
    let node: DeclaredWordSuffix = this;
    let found: number | undefined;
    for (let i = end - 1; i >= start; i--) {
      const next = node.next?.get(keyAt(i));
      if (!next) break;
      node = next;
      if (node.complete) found = i;
    }
    return found;
  }
}
