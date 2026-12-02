import { expect, test } from "bun:test";
import { appendLog, filesIn, isDir, isWritable, listDir, resolvePath } from "./fs.ts";

test("resolvePath handles ~, ., .. and repeated slashes", () => {
  expect(resolvePath("/root", "~/x")).toBe("/root/x");
  expect(resolvePath("/etc/bird", "../systemd//network/.")).toBe("/etc/systemd/network");
  expect(resolvePath("/etc", "/../..")).toBe("/");
  expect(resolvePath("/etc", "~")).toBe("/root");
});

test("directories are the base set plus ancestors of files", () => {
  const fs = { "/srv/a/b.txt": "x", "/etc/hostname": "r1\n" };
  expect(isDir(fs, "/srv")).toBe(true);
  expect(isDir(fs, "/srv/a")).toBe(true);
  expect(isDir(fs, "/etc/systemd/network")).toBe(true);
  expect(isDir(fs, "/etc/hostname")).toBe(false);
  expect(listDir(fs, "/")).toEqual([
    { name: "etc", dir: true },
    { name: "root", dir: true },
    { name: "run", dir: true },
    { name: "srv", dir: true },
    { name: "var", dir: true },
  ]);
});

test("filesIn lists matching files in name order", () => {
  const fs = { "/etc/systemd/network/20-b.network": "", "/etc/systemd/network/10-a.network": "", "/etc/systemd/network/x.link": "" };
  expect(filesIn(fs, "/etc/systemd/network", ".network")).toEqual(["/etc/systemd/network/10-a.network", "/etc/systemd/network/20-b.network"]);
});

test("writability: not under /run or /var/log, parent must exist, not a directory", () => {
  expect(isWritable({}, "/etc/bird/bird.conf")).toBe(true);
  expect(isWritable({}, "/run/bird/bird.conf")).toBe(false);
  expect(isWritable({}, "/var/log/bird.log")).toBe(false);
  expect(isWritable({}, "/nope/x")).toBe(false);
  expect(isWritable({}, "/etc")).toBe(false);
});

test("appendLog keeps the last lines", () => {
  const fs: Record<string, string> = {};
  appendLog(fs, "/var/log/x", ["a", "b"], 3);
  appendLog(fs, "/var/log/x", ["c", "d"], 3);
  expect(fs["/var/log/x"]).toBe("b\nc\nd\n");
});
