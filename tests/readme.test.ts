import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const CODE_BLOCK = /^```[\s\S]*?^```/gm;

function shapeOf(file: string) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  // A "#" inside a code block is a comment, not a section.
  const prose = text.replace(CODE_BLOCK, "");
  return {
    sections: prose.match(/^#+ /gm)?.length ?? 0,
    tables: prose.match(/^\| ---/gm)?.length ?? 0,
    codeBlocks: text.match(CODE_BLOCK)?.length ?? 0,
  };
}

it("keeps the same sections, tables and code blocks in both READMEs", () => {
  const english = shapeOf("README.md");

  // Without this, a pattern that finds nothing would also pass.
  expect(Math.min(...Object.values(english))).toBeGreaterThan(0);
  expect(shapeOf("README.es.md")).toEqual(english);
});
