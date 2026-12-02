import type { GameApi, ShellResult, View } from "./rpc.ts";

/** Stand-in for the game package until integration: fixed view, echoing shell. */
export function createStubGame(): GameApi {
  let view: View = { company: "NetOS Telecom", day: 1, cash: 100_000, alert: false, unreadMail: 1, devices: [{ id: "r1", hostname: "r1.city1" }] };
  let files: Record<string, string> = { "r1:/etc/hostname": "r1.city1\n" };
  return {
    newGame: () => view,
    load(data) {
      const parsed = JSON.parse(data) as { view: View; files: Record<string, string> };
      view = parsed.view;
      files = parsed.files;
      return view;
    },
    save: () => JSON.stringify({ view, files }),
    shell(devId, _sessionId, line): ShellResult {
      const [cmd, arg] = line.trim().split(/\s+/);
      if (cmd === "vi" && arg) return { output: "", effects: [{ kind: "openEditor", devId, path: arg }] };
      if (cmd === "clear") return { output: "", effects: [{ kind: "clear" }] };
      if (cmd === "exit") return { output: "logout\n", effects: [{ kind: "exit" }] };
      return { output: line ? `${line}\n` : "", effects: [] };
    },
    readFile: (devId, path) => files[`${devId}:${path}`] ?? null,
    writeFile(devId, path, content) {
      files[`${devId}:${path}`] = content;
    },
    endDay() {
      view = { ...view, day: view.day + 1, cash: view.cash - 1_000 };
      return view;
    },
    view: () => view,
  };
}
