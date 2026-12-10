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
  }

  step(text: string): CompactSurfaceTrie | undefined {
    let node: CompactSurfaceTrie | undefined = this;
    for (let i = 0; node && i < text.length; i++) node = node.children?.get(text[i]);
    return node;
  }
}
