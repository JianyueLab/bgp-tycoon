import { expect, test } from "bun:test";
import { appendLog, DEV_NULL, filesIn, isDir, isFile, isWritable, listDir, makeDir, readText, removeTree, resolvePath, touchesReadOnly, writeProblem, writeText, type Files } from "./fs.ts";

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

test("mkdir markers make empty directories; removing a last file keeps its directory", () => {
  const fs: Record<string, string> = {};
  makeDir(fs, "/etc/bird/peers");
  expect(isDir(fs, "/etc/bird/peers")).toBe(true);
  expect(isFile(fs, "/etc/bird/peers/")).toBe(false);
  expect(listDir(fs, "/etc/bird")).toEqual([{ name: "peers", dir: true }]);
  expect(filesIn(fs, "/etc/bird", ".conf")).toEqual([]);
  fs["/srv/a/b.txt"] = "x";
  removeTree(fs, "/srv/a/b.txt");
  expect(isDir(fs, "/srv/a")).toBe(true);
  removeTree(fs, "/srv");
  expect(isDir(fs, "/srv")).toBe(false);
  expect(fs).toEqual({ "/etc/bird/peers/": "" });
});

test("touchesReadOnly: under /run or /var/log, or holding one of them", () => {
  expect(touchesReadOnly("/run")).toBe(true);
  expect(touchesReadOnly("/var")).toBe(true);
  expect(touchesReadOnly("/var/log/bird.log")).toBe(true);
  expect(touchesReadOnly("/etc")).toBe(false);
  expect(touchesReadOnly("/variable")).toBe(false);
});

test("appendLog keeps the last lines", () => {
  const fs: Record<string, string> = {};
  appendLog(fs, "/var/log/x", ["a", "b"], 3);
  appendLog(fs, "/var/log/x", ["c", "d"], 3);
  expect(fs["/var/log/x"]).toBe("b\nc\nd\n");
});

test("readText, writeProblem and writeText follow the write rules; /dev/null is a sink", () => {
  const fs: Files = { "/etc/hostname": "r1\n" };
  expect(readText(fs, "/etc/hostname")).toBe("r1\n");
  expect(readText(fs, "/nope")).toBeUndefined();
  expect(readText(fs, "/etc")).toBeUndefined();
  expect(readText(fs, DEV_NULL)).toBe("");
  expect(writeProblem(fs, "/root/new")).toBeNull();
  expect(writeProblem(fs, DEV_NULL)).toBeNull();
  expect(writeProblem(fs, "/run/x")).toBe("Read-only file system");
  expect(writeProblem(fs, "/var/log/bird.log")).toBe("Read-only file system");
  expect(writeProblem(fs, "/nope/x")).toBe("No such file or directory");
  expect(writeProblem(fs, "/etc")).toBe("Is a directory");
  expect(writeProblem(fs, "/etc/hostname/x")).toBe("Not a directory");
  writeText(fs, "/root/a", "x\n", false);
  writeText(fs, "/root/a", "y\n", true);
  writeText(fs, DEV_NULL, "gone\n", false);
  expect(fs).toEqual({ "/etc/hostname": "r1\n", "/root/a": "x\ny\n" });
});
