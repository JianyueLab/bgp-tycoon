import { expect, test } from "bun:test";
import { expandHistory } from "./history.ts";

const H = ["ls /etc", "cd /etc/bird", "echo hi there"];

test("event designators", () => {
  expect(expandHistory("!!", H)).toEqual({ line: "echo hi there", changed: true });
  expect(expandHistory("!1", H)).toEqual({ line: "ls /etc", changed: true });
  expect(expandHistory("!-2", H)).toEqual({ line: "cd /etc/bird", changed: true });
  expect(expandHistory("!cd", H)).toEqual({ line: "cd /etc/bird", changed: true });
  expect(expandHistory("cat !$", H)).toEqual({ line: "cat there", changed: true });
  expect(expandHistory("sudo !! | head", H)).toEqual({ line: "sudo echo hi there | head", changed: true });
});

test("not expanded: single quotes, backslash, ! before blank = ( or end, !\" inside double quotes", () => {
  for (const l of ["echo '!!'", "echo \\!!", "echo a != b", "echo hi!", "x=!(y)", 'echo "hi!"']) expect(expandHistory(l, H)).toEqual({ line: l, changed: false });
  expect(expandHistory('echo "!!"', H)).toEqual({ line: 'echo "echo hi there"', changed: true });
});

test("unknown events", () => {
  expect(expandHistory("!nope", H)).toEqual({ error: "bash: !nope: event not found" });
  expect(expandHistory("!9", H)).toEqual({ error: "bash: !9: event not found" });
  expect(expandHistory("!-9", H)).toEqual({ error: "bash: !-9: event not found" });
  expect(expandHistory("!!", [])).toEqual({ error: "bash: !!: event not found" });
  expect(expandHistory("!$", [])).toEqual({ error: "bash: !$: event not found" });
});
