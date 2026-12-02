import type { GameApi, MailView, ShellResult, View } from "./rpc.ts";

const COMMANDS = ["birdc", "cat", "clear", "echo", "exit", "help", "history", "ip", "ls", "networkctl", "ping", "traceroute", "vi"];

const BIRD_CONF = `# /etc/bird/bird.conf
router id 203.0.113.1;

protocol device {}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export none; };
}
`;

const MAIL: MailView[] = [
  {
    id: "m1",
    thread: "welcome",
    day: 1,
    from: "CTO <cto@netos.example>",
    to: "noc@netos.example",
    subject: "Welcome aboard",
    body: "You own r1.city1 (AS 64512, 203.0.113.0/24).\nUpstream A is cabled on eth1; their details follow.\n",
    read: false,
  },
  {
    id: "m2",
    thread: "upstream-a",
    day: 1,
    from: "Upstream A NOC <noc@upstream-a.example>",
    to: "noc@netos.example",
    subject: "BGP session details",
    body: "Link: 198.51.100.0/31 (you .1, us .0)\nOur ASN: 64600\n",
    read: false,
  },
  {
    id: "m3",
    thread: "upstream-a",
    day: 1,
    from: "Upstream A NOC <noc@upstream-a.example>",
    to: "noc@netos.example",
    subject: "Re: BGP session details",
    body: "IPv6: 2001:db8:ffff::/127 (you ::1, us ::0)\n",
    read: false,
  },
];

const abs = (path: string) => (path.startsWith("/") ? path : `/${path}`);

/** Stand-in for the game package until integration: fixed world, echoing shell with `/` as cwd. */
export function createStubGame(): GameApi {
  let view: View = {
    company: "NetOS Telecom",
    day: 1,
    cash: 100_000,
    alert: false,
    unreadMail: 3,
    devices: [{ id: "r1", hostname: "r1.city1" }],
    mail: MAIL.map((m) => ({ ...m })),
  };
  let files: Record<string, string> = {
    "r1:/etc/hostname": "r1.city1\n",
    "r1:/etc/bird/bird.conf": BIRD_CONF,
    "r1:/etc/systemd/network/10-eth1.network": "[Match]\nName=eth1\n\n[Network]\nAddress=198.51.100.1/31\n",
    "r1:/var/log/bird.log": "",
  };
  const prompt = (devId: string) => {
    const host = view.devices.find((d) => d.id === devId)?.hostname ?? devId;
    return `root@${host.split(".")[0]}:/# `;
  };
  const withMail = (v: View): View => ({ ...v, unreadMail: v.mail.filter((m) => !m.read).length });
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
      const done = (output: string, effects: ShellResult["effects"] = []) => ({ output, effects, prompt: prompt(devId) });
      if ((cmd === "vi" || cmd === "vim") && arg) {
        const path = abs(arg);
        return done("", [{ kind: "openEditor", devId, path, readOnly: path.startsWith("/var/log/") }]);
      }
      if (cmd === "clear") return done("", [{ kind: "clear" }]);
      if (cmd === "exit" || cmd === "logout") return done("logout", [{ kind: "exit" }]);
      return done(line.trim());
    },
    complete(devId, _sessionId, line) {
      const words = line.split(" ");
      const word = words.at(-1) ?? "";
      if (words.length === 1) return COMMANDS.filter((c) => c.startsWith(word));
      const cut = word.lastIndexOf("/") + 1;
      const dir = abs(word.slice(0, cut));
      const prefix = word.slice(cut);
      const names = new Set<string>();
      for (const key of Object.keys(files)) {
        if (!key.startsWith(`${devId}:${dir}`)) continue;
        const rest = key.slice(devId.length + 1 + dir.length);
        const slash = rest.indexOf("/");
        const name = slash === -1 ? rest : rest.slice(0, slash + 1);
        if (name.startsWith(prefix)) names.add(name);
      }
      return [...names].sort().map((n) => word.slice(0, cut) + n);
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
    readMail(id) {
      view = withMail({ ...view, mail: view.mail.map((m) => (m.id === id ? { ...m, read: true } : m)) });
    },
  };
}
