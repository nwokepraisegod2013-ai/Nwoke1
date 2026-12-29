import Link from "next/link";
import { FileText, Plus, Search, Star } from "lucide-react";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { formatDistanceToNow } from "date-fns";
import {
  buildPaginationMetadata,
  parsePaginationParams,
} from "@/lib/pagination";
import { Prisma } from "@prisma/client";

type NotesPageProps = {
  searchParams: Promise<{
    q?: string;
    page?: string;
    pageSize?: string;
  }>;
};

export default async function NotesPage({ searchParams }: NotesPageProps) {
  const user = await getAppUser();

  if (!user) {
    return null;
  }

  const params = await searchParams;
  const query = params.q?.trim().slice(0, 120) ?? "";

  const paginationParams = parsePaginationParams(
    new URLSearchParams({
      ...(params.page ? { page: params.page } : {}),
      ...(params.pageSize ? { pageSize: params.pageSize } : {}),
    })
  );

  const where: Prisma.NoteWhereInput = {
    ownerId: user.id,
    isDeleted: false,
    isArchived: false,
    projectLinks: { none: {} },
    ...(query
      ? {
          OR: [
            { title: { contains: query, mode: "insensitive" } },
            { plainText: { contains: query, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const result = await prisma.$transaction(async (tx) => {
    const totalItems = await tx.note.count({ where });
    const totalPages = Math.ceil(totalItems / paginationParams.pageSize);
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
        isFavorite: true,
        updatedAt: true,
        folder: {
          select: { name: true },
        },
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

    if (query) search.set("q", query);
    search.set("page", String(targetPage));

    return `/workspace/notes?${search.toString()}`;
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
      <header className="page-header">
        <div>
          <div className="eyebrow">YOUR WORKSPACE</div>
          <h1>All notes</h1>
          <p>Everything you&apos;re thinking about, in one place.</p>
        </div>

        <Link className="button" href="/workspace/notes/new">
          <Plus size={17} /> New note
        </Link>
      </header>

      <form className="search-bar" method="GET" action="/workspace/notes">
        <Search size={17} />
        <input
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search titles and note content..."
          aria-label="Search notes"
        />
        {query ? (
          <Link href="/workspace/notes" aria-label="Clear search">
            Clear
          </Link>
        ) : null}
      </form>

      {notes.length ? (
        <>
          <div className="note-grid">
            {notes.map((note) => (
              <Link
                href={`/workspace/notes/${note.id}`}
                className="note-card"
                key={note.id}
              >
                <div className="note-card-top">
                  <FileText size={17} />
                  {note.isFavorite && <Star size={15} className="gold" />}
                </div>

                <h3>{note.title}</h3>

                <p>
                  {note.plainText.slice(0, 135) ||
                    "Start writing your ideas..."}
                </p>

                {note.folder && (
                  <small>Folder: {note.folder.name}</small>
                )}

                <small>
                  Edited{" "}
                  {formatDistanceToNow(note.updatedAt, {
                    addSuffix: true,
                  })}
                </small>
              </Link>
            ))}
          </div>

          <nav
            className="finance-pagination"
            aria-label="Notes pagination"
          >
            <span>
              Showing {firstItem}–{lastItem} of {pagination.totalItems} notes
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
          <FileText size={32} />
          <h2>{query ? "No matching notes" : "Your ideas start here"}</h2>
          <p>
            {query
              ? "Try another search term or clear your search."
              : "Create your first note and let Nwoke help you develop it."}
          </p>
          {query ? (
            <Link className="button" href="/workspace/notes">
              Clear search
            </Link>
          ) : (
            <Link className="button" href="/workspace/notes/new">
              <Plus size={16} /> Create a note
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
