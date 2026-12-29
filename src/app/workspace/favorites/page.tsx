import Link from "next/link";
import { FileText, Star } from "lucide-react";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  buildPaginationMetadata,
  parsePaginationParams,
} from "@/lib/pagination";

type FavoritesPageProps = {
  searchParams: Promise<{
    page?: string;
    pageSize?: string;
  }>;
};

export default async function FavoritesPage({
  searchParams,
}: FavoritesPageProps) {
  const user = await getAppUser();

  if (!user) {
    return null;
  }

  const params = await searchParams;

  const paginationParams = parsePaginationParams(
    new URLSearchParams({
      ...(params.page ? { page: params.page } : {}),
      ...(params.pageSize ? { pageSize: params.pageSize } : {}),
    })
  );

  const where: Prisma.NoteWhereInput = {
    ownerId: user.id,
    isFavorite: true,
    isDeleted: false,
    projectLinks: { none: {} },
  };

  const result = await prisma.$transaction(async (tx) => {
    const totalItems = await tx.note.count({ where });
    const totalPages = Math.ceil(
      totalItems / paginationParams.pageSize
    );

    const page = Math.min(
      paginationParams.page,
      Math.max(totalPages, 1)
    );

    const notes = await tx.note.findMany({
      where,
      orderBy: [
        { updatedAt: "desc" },
        { id: "desc" },
      ],
      skip: (page - 1) * paginationParams.pageSize,
      take: paginationParams.pageSize,
      select: {
        id: true,
        title: true,
        plainText: true,
        updatedAt: true,
      },
    });

    return {
      notes,
      pagination: buildPaginationMetadata(
        page,
        paginationParams.pageSize,
        totalItems
      ),
    };
  });

  const { notes, pagination } = result;

  function pageHref(targetPage: number) {
    const search = new URLSearchParams();

    search.set("page", String(targetPage));

    if (pagination.pageSize !== 20) {
      search.set("pageSize", String(pagination.pageSize));
    }

    return `/workspace/favorites?${search.toString()}`;
  }

  const firstItem =
    pagination.totalItems === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1;

  const lastItem = Math.min(
    pagination.page * pagination.pageSize,
    pagination.totalItems
  );

  return (
    <div className="page-wrap">
      <div className="eyebrow">YOUR COLLECTION</div>
      <h1>Favorites</h1>
      <p className="muted">
        Notes you have marked as important.
      </p>

      {notes.length > 0 ? (
        <>
          <div className="note-grid">
            {notes.map((note) => (
              <Link
                className="note-card"
                href={`/workspace/notes/${note.id}`}
                key={note.id}
              >
                <div className="note-card-top">
                  <FileText size={17} />
                  <Star size={15} className="gold" />
                </div>

                <h3>{note.title}</h3>

                <p>
                  {note.plainText.slice(0, 120) ||
                    "Start writing your ideas..."}
                </p>
              </Link>
            ))}
          </div>

          <nav
            className="finance-pagination"
            aria-label="Favorites pagination"
          >
            <span>
              Showing {firstItem}–{lastItem} of{" "}
              {pagination.totalItems} favorites
            </span>

            <div>
              {pagination.hasPreviousPage ? (
                <Link
                  className="button button-secondary"
                  href={pageHref(pagination.page - 1)}
                >
                  Previous
                </Link>
              ) : (
                <button
                  className="button button-secondary"
                  type="button"
                  disabled
                >
                  Previous
                </button>
              )}

              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>

              {pagination.hasNextPage ? (
                <Link
                  className="button button-secondary"
                  href={pageHref(pagination.page + 1)}
                >
                  Next
                </Link>
              ) : (
                <button
                  className="button button-secondary"
                  type="button"
                  disabled
                >
                  Next
                </button>
              )}
            </div>
          </nav>
        </>
      ) : (
        <div className="empty-state">
          <Star size={32} />
          <h2>No favorite notes yet</h2>
          <p>
            Notes you mark as important will appear here.
          </p>
          <Link className="button" href="/workspace/notes">
            Browse all notes
          </Link>
        </div>
      )}
    </div>
  );
}
