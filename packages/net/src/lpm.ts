import { prefixOf, type IpAddr, type Prefix } from "./ip.ts";

interface Node<T> {
  zero: Node<T> | null;
  one: Node<T> | null;
  entry: { prefix: Prefix; value: T } | null;
}

const newNode = <T>(): Node<T> => ({ zero: null, one: null, entry: null });

/** Bit reader for one address: IPv6 is split into four u32 words once, so walking is plain number math. */
function bitReader(addr: IpAddr): (i: number) => number {
  if (typeof addr === "number") return (i) => (addr >>> (31 - i)) & 1;
  const words = [Number((addr >> 96n) & 0xffffffffn), Number((addr >> 64n) & 0xffffffffn), Number((addr >> 32n) & 0xffffffffn), Number(addr & 0xffffffffn)];
  return (i) => (words[i >> 5]! >>> (31 - (i & 31))) & 1;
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
    const bit = bitReader(p.addr);
    let node = this.#root(p.addr);
    for (let i = 0; i < p.len; i++) {
      const key = bit(i) ? "one" : "zero";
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
    const bit = bitReader(addr);
    const bits = typeof addr === "number" ? 32 : 128;
    let node: Node<T> | null = this.#root(addr);
    let best = node.entry;
    for (let i = 0; i < bits && node; i++) {
      node = bit(i) ? node.one : node.zero;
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
