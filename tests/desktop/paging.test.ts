import { expect, it } from "vitest";
import { messagesFor } from "../../src/desktop/messages.ts";
import { createPaging, PAGE_SIZE } from "../../src/desktop/page/paging.ts";

const texts = messagesFor("es").panel;
const rows = (count: number) => Array.from({ length: count }, (_, position) => position);

it("draws the first 50, and counts all of them", () => {
  const paging = createPaging();
  expect(paging.cut(rows(120))).toEqual(rows(PAGE_SIZE));
  expect(paging.label(120, texts)).toBe("Ver más (50 de 120)");
});

it("draws 50 more each time, until there are no more", () => {
  const paging = createPaging();
  // The focus goes there.
  expect(paging.more()).toBe(50);
  expect(paging.cut(rows(120))).toHaveLength(100);
  expect(paging.label(120, texts)).toBe("Ver más (100 de 120)");
  expect(paging.more()).toBe(100);
  expect(paging.cut(rows(120))).toHaveLength(120);
  expect(paging.label(120, texts)).toBeNull();
});

it("has no button for a list that fits", () => {
  const paging = createPaging();
  expect(paging.label(0, texts)).toBeNull();
  expect(paging.label(50, texts)).toBeNull();
  expect(paging.label(51, texts)).toBe("Ver más (50 de 51)");
});

it("starts again for another list", () => {
  const paging = createPaging();
  paging.more();
  paging.reset();
  expect(paging.cut(rows(120))).toHaveLength(50);
});

it.each([
  [0, 50],
  [49, 50],
  [50, 100],
  [130, 150],
])("draws enough to have the row %d", (position, drawn) => {
  const paging = createPaging();
  paging.include(position);
  expect(paging.cut(rows(500))).toHaveLength(drawn);
});
