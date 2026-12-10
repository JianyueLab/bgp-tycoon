import { describe, expect, test } from "bun:test";
import { stubNet } from "../testing/fixture.ts";
import { sh } from "../testing/sh.ts";
import type { Effect, PromptResume } from "./host.ts";
import { resumeShell } from "./shell.ts";

const prompt = (effects: Effect[]): Extract<Effect, { kind: "prompt" }> => {
  expect(effects).toHaveLength(1);
  const e = effects[0]!;
  if (e.kind !== "prompt") throw new Error(`expected a prompt, got ${e.kind}`);
  return e;
};

describe("cp, mv and rm flags", () => {
  test("-i is refused until the terminal can answer", () => {
    const { run, host, s } = sh();
    expect(run("rm -i notes.txt")).toBe("rm: -i is not supported by the game yet");
    expect(s.lastStatus).toBe(1);
    expect(host.fs["/root/notes.txt"]).toBeDefined();
    expect(run("cp -i notes.txt x")).toBe("cp: -i is not supported by the game yet");
    expect(run("mv -i notes.txt x")).toBe("mv: -i is not supported by the game yet");
    expect(run("rm -fi notes.txt")).toBe("rm: -i is not supported by the game yet");
    expect(run("rm -if /nope")).toBe("");
  });

  test("cp -a copies recursively, -p is accepted", () => {
    const { run, host } = sh();
    host.fs["/root/d/a"] = "1\n";
    expect(run("cp -a d e")).toBe("");
    expect(host.fs["/root/e/a"]).toBe("1\n");
    expect(run("cp -p notes.txt n2")).toBe("");
    expect(host.fs["/root/n2"]).toBe(host.fs["/root/notes.txt"]);
  });

  test("mv -n never replaces, -f does", () => {
    const { run, host } = sh();
    host.fs["/root/x"] = "x\n";
    expect(run("mv -n notes.txt x")).toBe("");
    expect(host.fs["/root/x"]).toBe("x\n");
    expect(host.fs["/root/notes.txt"]).toBeDefined();
    expect(run("mv -f notes.txt x")).toBe("");
    expect(host.fs["/root/x"]).toStartWith("upstream A");
  });
});

describe("-i prompts (session.interactive)", () => {
  test("rm -i asks for each file and resumes with the rest of the line", () => {
    const { res, host, s } = sh();
    s.interactive = true;
    host.fs["/root/a"] = "1\n";
    host.fs["/root/b"] = "";
    const first = res("rm -i a b; echo done");
    expect(first.output).toBe("");
    const p1 = prompt(first.effects);
    expect(p1.text).toBe("rm: remove regular file 'a'? ");
    expect(p1.resume.cmd).toBe("rm");
    expect(p1.resume.args).toEqual(["-i", "a", "b"]);
    expect(p1.resume.rest).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(p1.resume)) as PromptResume).toEqual(p1.resume);
    const second = resumeShell(host, s, p1.resume, "y", stubNet());
    expect(host.fs["/root/a"]).toBeUndefined();
    const p2 = prompt(second.effects);
    expect(p2.text).toBe("rm: remove regular empty file 'b'? ");
    expect(p2.resume.args).toEqual(["-i", "b"]);
    const third = resumeShell(host, s, p2.resume, "n", stubNet());
    expect(host.fs["/root/b"]).toBe("");
    expect(third).toEqual({ output: "done", effects: [] });
  });

  test("cp -i and mv -i ask before replacing a file", () => {
    const { res, host, s } = sh();
    s.interactive = true;
    host.fs["/root/c"] = "old\n";
    const cp = prompt(res("cp -i notes.txt c").effects);
    expect(cp.text).toBe("cp: overwrite 'c'? ");
    resumeShell(host, s, cp.resume, "yes", stubNet());
    expect(host.fs["/root/c"]).toStartWith("upstream A");
    host.fs["/root/c"] = "old\n";
    const mv = prompt(res("mv -i notes.txt c").effects);
    expect(mv.text).toBe("mv: overwrite 'c'? ");
    expect(resumeShell(host, s, mv.resume, "n", stubNet())).toEqual({ output: "", effects: [] });
    expect(host.fs["/root/c"]).toBe("old\n");
    expect(res("cp -i notes.txt new").effects).toEqual([]);
    expect(host.fs["/root/new"]).toStartWith("upstream A");
  });

  test("rm -i and cp -i keep their redirects across answers", () => {
    const { res, host, s } = sh();
    s.interactive = true;
    host.fs["/root/a"] = "1\n";
    host.fs["/root/b"] = "2\n";
    const p1 = prompt(res("rm -i a b 2>/dev/null").effects);
    expect(p1.resume.stderr).toEqual({ kind: "null" });
    const second = resumeShell(host, s, p1.resume, "y", stubNet());
    const p2 = prompt(second.effects);
    expect(p2.resume.stderr).toEqual({ kind: "null" });
    expect(resumeShell(host, s, p2.resume, "y", stubNet())).toEqual({ output: "", effects: [] });
    expect(host.fs["/root/a"]).toBeUndefined();
    expect(host.fs["/root/b"]).toBeUndefined();
    host.fs["/root/d/notes.txt"] = "old\n";
    const cp = prompt(res("cp -i notes.txt nope d >log 2>&1").effects);
    expect(host.fs["/root/log"]).toBe("");
    expect(resumeShell(host, s, cp.resume, "y", stubNet())).toEqual({ output: "", effects: [] });
    expect(host.fs["/root/d/notes.txt"]).toStartWith("upstream A");
    expect(host.fs["/root/log"]).toContain("nope");
  });

  test("rm -ri asks once for a directory", () => {
    const { res, host, s } = sh();
    s.interactive = true;
    host.fs["/root/d/a"] = "1\n";
    const p = prompt(res("rm -ri d").effects);
    expect(p.text).toBe("rm: remove directory 'd'? ");
    resumeShell(host, s, p.resume, "Y", stubNet());
    expect(Object.keys(host.fs).some((k) => k.startsWith("/root/d/"))).toBe(false);
  });
});
