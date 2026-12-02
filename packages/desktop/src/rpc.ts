/** Typed request/response RPC between the desktop (main thread) and the simulation worker. */

export interface DeviceView {
  id: string;
  hostname: string;
}

/** What the desktop renders; pushed by the worker after every change. */
export interface View {
  company: string;
  day: number;
  cash: number;
  alert: boolean;
  unreadMail: number;
  devices: DeviceView[];
}

export type Effect =
  | { kind: "openEditor"; devId: string; path: string }
  | { kind: "clear" }
  | { kind: "exit" };

export interface ShellResult {
  output: string;
  effects: Effect[];
}

/** Methods the worker exposes (decision 14). Implementations may be sync or async. */
export interface GameApi {
  newGame(seed: number): View;
  load(data: string): View;
  save(): string;
  shell(devId: string, sessionId: string, line: string): ShellResult;
  readFile(devId: string, path: string): string | null;
  writeFile(devId: string, path: string, content: string): void;
  endDay(): View;
  view(): View;
}

export type Method = keyof GameApi;

/** Methods after which the worker pushes a fresh view. */
export const MUTATING: readonly Method[] = ["newGame", "load", "shell", "writeFile", "endDay"];

type Impl = { [K in Method]: (...args: Parameters<GameApi[K]>) => ReturnType<GameApi[K]> | Promise<ReturnType<GameApi[K]>> };

export type Client = { [K in Method]: (...args: Parameters<GameApi[K]>) => Promise<ReturnType<GameApi[K]>> } & {
  onView(listener: (view: View) => void): () => void;
};

export type Request = { [K in Method]: { kind: "req"; id: number; method: K; args: Parameters<GameApi[K]> } }[Method];
export type Message =
  | Request
  | { kind: "res"; id: number; ok: true; value: unknown }
  | { kind: "res"; id: number; ok: false; error: string }
  | { kind: "view"; view: View };

/** The subset of MessagePort / Worker / DedicatedWorkerGlobalScope used here. */
export interface Port {
  postMessage(message: Message): void;
  addEventListener(type: "message", listener: (event: MessageEvent<Message>) => void): void;
}

const METHODS: readonly Method[] = ["newGame", "load", "save", "shell", "readFile", "writeFile", "endDay", "view"];

export function createClient(port: Port): Client {
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const listeners = new Set<(view: View) => void>();
  port.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.kind === "view") {
      for (const l of listeners) l(msg.view);
    } else if (msg.kind === "res") {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new Error(msg.error));
    }
  });
  const call = (method: Method, args: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      port.postMessage({ kind: "req", id, method, args } as Request);
    });
  const client = {
    onView(listener: (view: View) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  } as Record<string, unknown>;
  for (const m of METHODS) client[m] = (...args: unknown[]) => call(m, args);
  return client as Client;
}

/** Serves `impl` on `port`; pushes `view` after mutating calls. */
export function serve(port: Port, impl: Impl): void {
  port.addEventListener("message", async (event) => {
    const msg = event.data;
    if (msg.kind !== "req") return;
    let value: unknown;
    try {
      const fn = impl[msg.method] as (...a: unknown[]) => unknown;
      value = await fn.apply(impl, msg.args);
    } catch (e) {
      port.postMessage({ kind: "res", id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) });
      return;
    }
    port.postMessage({ kind: "res", id: msg.id, ok: true, value });
    if (!MUTATING.includes(msg.method)) return;
    try {
      port.postMessage({ kind: "view", view: await impl.view() });
    } catch (e) {
      console.error("view push failed", e);
    }
  });
}
