import assert from "node:assert/strict";
import { test } from "node:test";

import { add, subtract } from "../src/calc.js";

test("add sums two numbers", () => {
  assert.equal(add(2, 3), 5);
  assert.equal(add(-1, 1), 0);
});

test("subtract takes the second number from the first", () => {
  assert.equal(subtract(5, 3), 2);
  assert.equal(subtract(3, 5), -2);
});
