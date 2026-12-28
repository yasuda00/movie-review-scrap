import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { auth } from "@/lib/auth/server";
import { buildTmdbPosterUrl } from "@/lib/tmdb";
import type { SourceStatuses } from "@/lib/reviews";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { data } = await auth.getSession();
  const user = data?.user;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const runId = Number(id);
  if (!Number.isInteger(runId) || runId <= 0) {
    return NextResponse.json({ error: "Invalid scrape run id" }, { status: 400 });
  }

  const run = await db.orm.public.ScrapeRun.where({
    id: runId,
    requestedBy: user.id,
  })
    .include("movie")
    .include("reviews", (reviews) => reviews.orderBy((r) => r.id.asc()))
    .first();

  if (!run) {
    return NextResponse.json({ error: "Scrape run not found" }, { status: 404 });
  }

  return NextResponse.json({
    run: {
      id: run.id,
      status: run.status,
      sourceStatuses: run.sourceStatuses as unknown as SourceStatuses,
      error: run.error,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      movie: {
        id: run.movie.id,
        tmdbId: run.movie.tmdbId,
        imdbId: run.movie.imdbId,
        title: run.movie.title,
        releaseYear: run.movie.releaseYear,
        overview: run.movie.overview,
        posterUrl: buildTmdbPosterUrl(run.movie.posterPath),
        tmdbRating: run.movie.tmdbRating,
      },
      reviews: run.reviews,
    },
  });
}
