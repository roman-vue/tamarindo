import type { PanelTexts } from "../panel-contract.ts";

export const PAGE_SIZE = 50;

export type Paging = ReturnType<typeof createPaging>;

/** How much of a long list is drawn: thousands of rows would freeze the page. */
export function createPaging() {
  let limit = PAGE_SIZE;
  return {
    /** For another list, or another search. */
    reset(): void {
      limit = PAGE_SIZE;
    },
    /** Draws one page more. Returns the position of the first new row. */
    more(): number {
      limit += PAGE_SIZE;
      return limit - PAGE_SIZE;
    },
    /** Draws enough pages to have the row in this position. */
    include(position: number): void {
      while (position >= limit) limit += PAGE_SIZE;
    },
    limit: () => limit,
    cut: <T>(rows: readonly T[]): T[] => rows.slice(0, limit),
    /** Like "See more (50 of 1200)". Null when everything is drawn. */
    label(total: number, texts: Pick<PanelTexts, "seeMore">): string | null {
      if (total <= limit) return null;
      return texts.seeMore.replace("{shown}", String(limit)).replace("{total}", String(total));
    },
  };
}
