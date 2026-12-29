import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildPaginationMetadata,
  parsePaginationParams,
} from "@/lib/pagination";

describe("pagination parameter parsing", () => {
  it("uses the default page and page size when parameters are missing", () => {
    const result = parsePaginationParams(new URLSearchParams());

    expect(result).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      skip: 0,
      take: DEFAULT_PAGE_SIZE,
    });
  });

  it("parses a requested page and page size", () => {
    const result = parsePaginationParams(
      new URLSearchParams("page=3&pageSize=25")
    );

    expect(result).toEqual({
      page: 3,
      pageSize: 25,
      skip: 50,
      take: 25,
    });
  });

  it("caps page size at the maximum", () => {
    const result = parsePaginationParams(
      new URLSearchParams("page=2&pageSize=500")
    );

    expect(result.pageSize).toBe(MAX_PAGE_SIZE);
    expect(result.take).toBe(MAX_PAGE_SIZE);
    expect(result.skip).toBe(MAX_PAGE_SIZE);
  });

  it("uses defaults for zero, negative, decimal, and malformed values", () => {
    for (const value of ["0", "-2", "2.5", "abc", ""]) {
      const result = parsePaginationParams(
        new URLSearchParams(`page=${encodeURIComponent(value)}&pageSize=${encodeURIComponent(value)}`)
      );

      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(DEFAULT_PAGE_SIZE);
      expect(result.skip).toBe(0);
    }
  });

  it("prevents unsafe skip values from reaching database queries", () => {
    const result = parsePaginationParams(
      new URLSearchParams("page=9007199254740991&pageSize=100")
    );

    expect(result.page).toBe(1);
    expect(result.skip).toBe(0);
    expect(result.take).toBe(100);
  });
});

describe("pagination metadata", () => {
  it("calculates page counts and navigation flags", () => {
    expect(buildPaginationMetadata(2, 20, 45)).toEqual({
      page: 2,
      pageSize: 20,
      totalItems: 45,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("handles the first page", () => {
    expect(buildPaginationMetadata(1, 20, 45)).toMatchObject({
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
    });
  });

  it("handles the last page", () => {
    expect(buildPaginationMetadata(3, 20, 45)).toMatchObject({
      totalPages: 3,
      hasNextPage: false,
      hasPreviousPage: true,
    });
  });

  it("handles an empty collection", () => {
    expect(buildPaginationMetadata(1, 20, 0)).toEqual({
      page: 1,
      pageSize: 20,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("does not report a previous page when the requested page is beyond the collection", () => {
    expect(buildPaginationMetadata(5, 20, 45)).toMatchObject({
      totalPages: 3,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("normalizes negative total counts to zero", () => {
    expect(buildPaginationMetadata(1, 20, -5).totalItems).toBe(0);
  });
});
