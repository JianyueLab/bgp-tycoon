import { type Af, type IpAddr, type Prefix } from "./ip.ts";

interface Node<T> {
  child: [Node<T> | undefined, Node<T> | undefined];
  entry?: { prefix: Prefix; value: T };
}

const newNode = <T>(): Node<T> => ({ child: [undefined, undefined] });

/** Bit `i` (0 = most significant) of an address or prefix value. */
function bit(af: Af, v: number | bigint, i: number): 0 | 1 {
  return (af === 4 ? (Number(v) >>> (31 - i)) & 1 : Number((BigInt(v) >> BigInt(127 - i)) & 1n)) as 0 | 1;
}

/** Binary trie per address family; longest-prefix match. */
export class Lpm<T> {
  #roots: Record<Af, Node<T>> = { 4: newNode(), 6: newNode() };
  #size = 0;

  get size(): number {
    return this.#size;
  }

  /** Replaces an existing exact entry. */
  insert(p: Prefix, value: T): void {
    let n = this.#roots[p.af];
    for (let i = 0; i < p.len; i++) {
      const b = bit(p.af, p.v, i);
      n = n.child[b] ??= newNode();
    }
    if (!n.entry) this.#size++;
    n.entry = { prefix: { ...p }, value };
  }

  remove(p: Prefix): boolean {
    const path: Node<T>[] = [this.#roots[p.af]];
    for (let i = 0; i < p.len; i++) {
      const next = path[i]!.child[bit(p.af, p.v, i)];
      if (!next) return false;
      path.push(next);
    }
    const n = path[p.len]!;
    if (!n.entry) return false;
    delete n.entry;
    this.#size--;
    // Prune empty leaves back toward the root.
    for (let i = p.len; i > 0; i--) {
      const node = path[i]!;
      if (node.entry || node.child[0] || node.child[1]) break;
      path[i - 1]!.child[bit(p.af, p.v, i - 1)] = undefined;
    }
    return true;
  }

  exact(p: Prefix): T | undefined {
    let n: Node<T> | undefined = this.#roots[p.af];
    for (let i = 0; i < p.len && n; i++) n = n.child[bit(p.af, p.v, i)];
    return n?.entry?.value;
  }

  lookup(a: IpAddr): { prefix: Prefix; value: T } | undefined {
    let n: Node<T> | undefined = this.#roots[a.af];
    let best = n.entry;
    const max = a.af === 4 ? 32 : 128;
    for (let i = 0; i < max && n; i++) {
      n = n.child[bit(a.af, a.v, i)];
      if (n?.entry) best = n.entry;
    }
    return best && { prefix: { ...best.prefix }, value: best.value };
  }

  /** Ascending `comparePrefix` order: pre-order walk, 0 before 1, v4 before v6. */
  entries(): { prefix: Prefix; value: T }[] {
    const out: { prefix: Prefix; value: T }[] = [];
    const walk = (n: Node<T> | undefined) => {
      if (!n) return;
      if (n.entry) out.push({ prefix: { ...n.entry.prefix }, value: n.entry.value });
      walk(n.child[0]);
      walk(n.child[1]);
    };
    walk(this.#roots[4]);
    walk(this.#roots[6]);
    return out;
  }
}
