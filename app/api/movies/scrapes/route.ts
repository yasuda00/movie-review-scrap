import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { auth } from "@/lib/auth/server";
import { buildTmdbPosterUrl } from "@/lib/tmdb";
import type { SourceStatuses } from "@/lib/reviews";

export async function GET() {
  const { data } = await auth.getSession();
  const user = data?.user;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const runs = await db.orm.public.ScrapeRun.where({ requestedBy: user.id })
    .include("movie")
    .orderBy((r) => r.createdAt.desc())
    .limit(15)
    .all();

  return NextResponse.json({
    runs: runs.map((run) => {
      const statuses = run.sourceStatuses as unknown as SourceStatuses;
      const totalReviews = Object.values(statuses ?? {}).reduce(
        (sum, item) => sum + (item?.count ?? 0),
        0
      );

      return {
        id: run.id,
        status: run.status,
        sourceStatuses: statuses,
        error: run.error,
        totalReviews,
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
      };
    }),
  });
}
