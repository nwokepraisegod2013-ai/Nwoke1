export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type PaginationParams = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
};

export type PaginationMetadata = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

function parsePositiveInteger(
  value: string | null,
  fallback: number
): number {
  if (!value || !/^\d+$/.test(value)) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return parsed;
}

export function parsePaginationParams(
  searchParams: URLSearchParams
): PaginationParams {
  const page = parsePositiveInteger(
    searchParams.get("page"),
    1
  );

  const requestedPageSize = parsePositiveInteger(
    searchParams.get("pageSize"),
    DEFAULT_PAGE_SIZE
  );

  const pageSize = Math.min(requestedPageSize, MAX_PAGE_SIZE);
  const skip = (page - 1) * pageSize;

  if (!Number.isSafeInteger(skip)) {
    return {
      page: 1,
      pageSize,
      skip: 0,
      take: pageSize,
    };
  }

  return {
    page,
    pageSize,
    skip,
    take: pageSize,
  };
}

export function buildPaginationMetadata(
  page: number,
  pageSize: number,
  totalItems: number
): PaginationMetadata {
  const safeTotalItems = Math.max(0, totalItems);
  const totalPages = Math.ceil(safeTotalItems / pageSize);

  return {
    page,
    pageSize,
    totalItems: safeTotalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1 && page <= totalPages,
  };
}
