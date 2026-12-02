import { prefixOf, type IpAddr, type Prefix } from "./ip.ts";

interface Node<T> {
  zero: Node<T> | null;
  one: Node<T> | null;
  entry: { prefix: Prefix; value: T } | null;
}

const newNode = <T>(): Node<T> => ({ zero: null, one: null, entry: null });

/** The address as u32 words (one for IPv4, four for IPv6), so walking the trie is plain number math. */
function words(addr: IpAddr): number[] {
  if (typeof addr === "number") return [addr];
  return [Number((addr >> 96n) & 0xffffffffn), Number((addr >> 64n) & 0xffffffffn), Number((addr >> 32n) & 0xffffffffn), Number(addr & 0xffffffffn)];
}

/** Binary trie keyed by prefix with longest-prefix-match lookup. Holds both families in separate roots. */
export class Lpm<T> {
  readonly #v4: Node<T> = newNode();
  readonly #v6: Node<T> = newNode();
  #size = 0;

  get size(): number {
    return this.#size;
  }

  #root(addr: IpAddr): Node<T> {
    return typeof addr === "number" ? this.#v4 : this.#v6;
  }

  #find(p: Prefix, create: boolean): Node<T> | null {
    const w = words(p.addr);
    let node = this.#root(p.addr);
    for (let i = 0; i < p.len; i++) {
      const key = (w[i >> 5]! >>> (31 - (i & 31))) & 1 ? "one" : "zero";
      let next = node[key];
      if (!next) {
        if (!create) return null;
        next = newNode();
        node[key] = next;
      }
      node = next;
    }
    return node;
  }

  set(p: Prefix, value: T): void {
    const node = this.#find(p, true)!;
    if (!node.entry) this.#size++;
    node.entry = { prefix: prefixOf(p.addr, p.len), value };
  }

  get(p: Prefix): T | undefined {
    return this.#find(p, false)?.entry?.value;
  }

  delete(p: Prefix): boolean {
    const node = this.#find(p, false);
    if (!node?.entry) return false;
    node.entry = null;
    this.#size--;
    return true;
  }

  lookup(addr: IpAddr): { prefix: Prefix; value: T } | null {
    const w = words(addr);
    const bits = w.length * 32;
    let node: Node<T> | null = this.#root(addr);
    let best = node.entry;
    for (let i = 0; i < bits && node; i++) {
      node = (w[i >> 5]! >>> (31 - (i & 31))) & 1 ? node.one : node.zero;
      if (node?.entry) best = node.entry;
    }
    return best;
  }

  /** All entries ordered by family, address, then length. */
  entries(): { prefix: Prefix; value: T }[] {
    const out: { prefix: Prefix; value: T }[] = [];
    const walk = (node: Node<T> | null): void => {
      if (!node) return;
      if (node.entry) out.push(node.entry);
      walk(node.zero);
      walk(node.one);
    };
    walk(this.#v4);
    walk(this.#v6);
    return out;
  }
}
