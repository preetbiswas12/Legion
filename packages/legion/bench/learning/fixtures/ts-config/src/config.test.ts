import { expect, test } from "bun:test"
import { parseTimeout } from "./config"

test("parseTimeout falls back for missing or invalid values", () => {
  expect(parseTimeout("2500")).toBe(2500)
  expect(parseTimeout(undefined)).toBe(5000)
  expect(parseTimeout("soon")).toBe(5000)
})
