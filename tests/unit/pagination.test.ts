import { describe, expect, it } from "vitest";
import { PAGE_SIZES, paginateArray } from "../../convex/lib/pagination";
import { buildPageItems } from "../../src/components/ui/Pagination";

const items = Array.from({ length: 9 }, (_, index) => index + 1);

describe("paginateArray", () => {
  it("returns the requested page slice with totals", () => {
    expect(paginateArray(items, 1, 6)).toEqual({
      items: [1, 2, 3, 4, 5, 6],
      page: 1,
      pageSize: 6,
      totalItems: 9,
      totalPages: 2,
    });
    // A second page holds completely different items and can be smaller.
    expect(paginateArray(items, 2, 6)).toEqual({
      items: [7, 8, 9],
      page: 2,
      pageSize: 6,
      totalItems: 9,
      totalPages: 2,
    });
  });

  it("handles exact multiples without an empty trailing page", () => {
    const nine = Array.from({ length: 9 }, (_, index) => index + 1);
    expect(paginateArray(nine, 3, 3)).toMatchObject({ items: [7, 8, 9], page: 3, totalPages: 3 });
    expect(paginateArray(nine, 4, 3)).toMatchObject({ items: [7, 8, 9], page: 3, totalPages: 3 });
  });

  it("clamps out-of-range and invalid page numbers instead of returning empty pages", () => {
    expect(paginateArray(items, 99, 6)).toMatchObject({ items: [7, 8, 9], page: 2 });
    expect(paginateArray(items, 0, 6)).toMatchObject({ items: [1, 2, 3, 4, 5, 6], page: 1 });
    expect(paginateArray(items, -4, 6)).toMatchObject({ page: 1 });
    expect(paginateArray(items, 2.9, 6)).toMatchObject({ page: 2 });
    expect(paginateArray(items, undefined, 6)).toMatchObject({ page: 1 });
    expect(paginateArray(items, Number.NaN, 6)).toMatchObject({ page: 1 });
    expect(paginateArray(items, Number.POSITIVE_INFINITY, 6)).toMatchObject({ page: 1 });
  });

  it("reports an empty list as page 1 of 1", () => {
    expect(paginateArray([], 3, 5)).toEqual({
      items: [],
      page: 1,
      pageSize: 5,
      totalItems: 0,
      totalPages: 1,
    });
  });

  it("rejects non-positive or fractional page sizes", () => {
    expect(() => paginateArray(items, 1, 0)).toThrow(/positive integer/);
    expect(() => paginateArray(items, 1, 2.5)).toThrow(/positive integer/);
  });

  it("covers every item exactly once across pages for any configured page size", () => {
    const fifty = Array.from({ length: 50 }, (_, index) => index);
    for (const pageSize of Object.values(PAGE_SIZES)) {
      const collected: number[] = [];
      const totalPages = Math.ceil(50 / pageSize);
      for (let page = 1; page <= totalPages; page += 1) {
        collected.push(...paginateArray(fifty, page, pageSize).items);
      }
      expect(collected).toEqual(fifty);
    }
  });
});

describe("buildPageItems (numbered pager window)", () => {
  it("lists every page when there are seven or fewer", () => {
    expect(buildPageItems(1, 1)).toEqual([1]);
    expect(buildPageItems(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageItems(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("collapses the middle with ellipses around the current page", () => {
    expect(buildPageItems(1, 20)).toEqual([1, 2, 3, 4, "ellipsis", 20]);
    expect(buildPageItems(3, 20)).toEqual([1, 2, 3, 4, "ellipsis", 20]);
    expect(buildPageItems(10, 20)).toEqual([1, "ellipsis", 9, 10, 11, "ellipsis", 20]);
    expect(buildPageItems(18, 20)).toEqual([1, "ellipsis", 17, 18, 19, 20]);
    expect(buildPageItems(20, 20)).toEqual([1, "ellipsis", 17, 18, 19, 20]);
  });

  it("never emits duplicate, out-of-range or adjacent ellipsis items", () => {
    for (let total = 8; total <= 30; total += 1) {
      for (let current = 1; current <= total; current += 1) {
        const items = buildPageItems(current, total);
        const numbers = items.filter((item): item is number => typeof item === "number");
        expect(numbers[0]).toBe(1);
        expect(numbers[numbers.length - 1]).toBe(total);
        expect(numbers).toContain(current);
        expect(new Set(numbers).size).toBe(numbers.length);
        expect(numbers.every((n) => n >= 1 && n <= total)).toBe(true);
        for (let i = 1; i < items.length; i += 1) {
          expect(items[i] === "ellipsis" && items[i - 1] === "ellipsis").toBe(false);
        }
      }
    }
  });
});
