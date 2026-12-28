import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { auth } from "@/lib/auth/server";
import { inngest, movieReviewsScrapeRequested } from "@/lib/inngest/client";
import { createInitialSourceStatuses } from "@/lib/reviews";
import {
  TmdbApiError,
  TmdbConfigError,
  buildTmdbPosterUrl,
  getTmdbMovieDetails,
} from "@/lib/tmdb";

const createScrapeSchema = z.object({
  tmdbId: z.number().int().positive(),
});

export async function POST(request: Request) {
  const { data } = await auth.getSession();
  const user = data?.user;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createScrapeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid tmdbId", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  let details;
  try {
    details = await getTmdbMovieDetails(parsed.data.tmdbId);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { error: err.message, code: "TMDB_NOT_CONFIGURED" },
        { status: 503 }
      );
    }
    if (err instanceof TmdbApiError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status === 404 ? 404 : 502 }
      );
    }
    return NextResponse.json(
      { error: "Failed to load movie details from TMDB." },
      { status: 500 }
    );
  }

  const existingMovie = await db.orm.public.Movie.where({
    tmdbId: details.tmdbId,
  }).first();

  const movie = existingMovie
    ? await db.orm.public.Movie.where({ id: existingMovie.id }).updateFirst({
        imdbId: details.imdbId,
        title: details.title,
        releaseYear: details.releaseYear,
        overview: details.overview,
        posterPath: details.posterPath,
        tmdbRating: details.tmdbRating,
      })
    : await db.orm.public.Movie.create({
        tmdbId: details.tmdbId,
        imdbId: details.imdbId,
        title: details.title,
        releaseYear: details.releaseYear,
        overview: details.overview,
        posterPath: details.posterPath,
        tmdbRating: details.tmdbRating,
      });

  if (!movie) {
    return NextResponse.json(
      { error: "Failed to save movie record." },
      { status: 500 }
    );
  }

  const scrapeRun = await db.orm.public.ScrapeRun.create({
    movieId: movie.id,
    requestedBy: user.id,
    status: "queued",
    sourceStatuses: createInitialSourceStatuses("pending"),
    error: null,
  });

  try {
    const { ids } = await inngest.send(
      movieReviewsScrapeRequested.create({
        scrapeRunId: scrapeRun.id,
        movieId: movie.id,
        requestedBy: user.id,
      })
    );

    return NextResponse.json(
      {
        ok: true,
        scrapeRunId: scrapeRun.id,
        eventIds: ids,
        movie: {
          ...movie,
          posterUrl: buildTmdbPosterUrl(movie.posterPath),
        },
      },
      { status: 202 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to enqueue scrape job.";
    await db.orm.public.ScrapeRun.where({ id: scrapeRun.id }).updateFirst({
      status: "failed",
      error: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
