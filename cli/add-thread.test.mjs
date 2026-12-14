import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs } from "./add-thread.mjs";

test("takes the url first and the options by name", () => {
  const a = parseArgs(["https://www.reddit.com/r/weather/comments/abc123/x/", "--title", "A title", "--file", "t.txt"]);
  assert.deepEqual(a, { url: "https://www.reddit.com/r/weather/comments/abc123/x/", title: "A title", file: "t.txt" });
});

test("an empty command line leaves everything blank", () => {
  assert.deepEqual(parseArgs([]), { url: "", file: "", title: "" });
});
