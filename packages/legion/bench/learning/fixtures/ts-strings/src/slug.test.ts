import { expect, test } from "bun:test"
import { slugify } from "./slug"

test("slugify removes punctuation and surrounding dashes", () => {
  expect(slugify("  Hello, World!  ")).toBe("hello-world")
})
