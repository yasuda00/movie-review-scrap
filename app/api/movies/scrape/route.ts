import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { auth } from "@/lib/auth/server";
import {
  GitHubApiError,
  GitHubConfigError,
  dispatchScrapeWorkflow,
} from "@/lib/github";
import {
  createInitialSourceStatuses,
  type SourceStatus,
} from "@/lib/reviews";
import {
  TmdbApiError,
  TmdbConfigError,
  buildTmdbPosterUrl,
  buildTmdbReviewsPageUrl,
  getTmdbMovieDetails,
  getTmdbMovieReviews,
  type TmdbMovieReview,
} from "@/lib/tmdb";

const createScrapeSchema = z.object({
  tmdbId: z.number().int().positive(),
});

function logScrapeError(
  stage: string,
  err: unknown,
  context: Record<string, unknown> = {}
) {
  const payload = {
    stage,
    ...context,
    errorName: err instanceof Error ? err.name : typeof err,
    message: err instanceof Error ? err.message : String(err),
    status:
      err instanceof TmdbApiError || err instanceof GitHubApiError
        ? err.status
        : undefined,
  };
  console.error("[movies/scrape]", JSON.stringify(payload));
}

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
    logScrapeError("tmdb_details", err, {
      tmdbId: parsed.data.tmdbId,
      userId: user.id,
    });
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

  const tmdbReviewsUrl = buildTmdbReviewsPageUrl(details.tmdbId);
  let tmdbReviews: TmdbMovieReview[] = [];
  let tmdbStatus: SourceStatus;

  try {
    tmdbReviews = await getTmdbMovieReviews(details.tmdbId);
    tmdbStatus = {
      status: "completed",
      url: tmdbReviewsUrl,
      count: tmdbReviews.length,
      error: null,
    };
  } catch (err) {
    logScrapeError("tmdb_reviews", err, {
      tmdbId: details.tmdbId,
      userId: user.id,
    });
    tmdbStatus = {
      status: "failed",
      url: tmdbReviewsUrl,
      count: 0,
      error:
        err instanceof Error ? err.message : "Failed to load TMDB reviews.",
    };
  }

  let movie;
  let scrapeRun;
  try {
    const existingMovie = await db.orm.public.Movie.where({
      tmdbId: details.tmdbId,
    }).first();

    const savedMovie = existingMovie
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

    if (!savedMovie) {
      logScrapeError("db_upsert_movie", new Error("Movie upsert returned null"), {
        tmdbId: details.tmdbId,
        userId: user.id,
      });
      return NextResponse.json(
        { error: "Failed to save movie record." },
        { status: 500 }
      );
    }

    movie = savedMovie;
    scrapeRun = await db.transaction(async (tx) => {
      const run = await tx.orm.public.ScrapeRun.create({
        movieId: savedMovie.id,
        requestedBy: user.id,
        status: "queued",
        sourceStatuses: createInitialSourceStatuses("pending", tmdbStatus),
        error: null,
      });

      for (const review of tmdbReviews) {
        await tx.orm.public.Review.create({
          movieId: savedMovie.id,
          scrapeRunId: run.id,
          source: "tmdb",
          sourceUrl: review.sourceUrl,
          author: review.author,
          title: null,
          rating: review.rating,
          content: review.content,
          publishedAt: review.publishedAt,
        });
      }

      return run;
    });
  } catch (err) {
    logScrapeError("db_persist", err, {
      tmdbId: details.tmdbId,
      userId: user.id,
    });
    return NextResponse.json(
      { error: "Failed to save scrape run." },
      { status: 500 }
    );
  }

  try {
    await dispatchScrapeWorkflow({
      scrapeRunId: scrapeRun.id,
      movieId: movie.id,
    });

    return NextResponse.json(
      {
        ok: true,
        scrapeRunId: scrapeRun.id,
        tmdbReviewCount: tmdbReviews.length,
        movie: {
          ...movie,
          posterUrl: buildTmdbPosterUrl(movie.posterPath),
        },
      },
      { status: 202 }
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to dispatch GitHub Actions scrape workflow.";

    logScrapeError("github_dispatch", err, {
      scrapeRunId: scrapeRun.id,
      movieId: movie.id,
      tmdbId: details.tmdbId,
      userId: user.id,
    });

    try {
      await db.orm.public.ScrapeRun.where({ id: scrapeRun.id }).updateFirst({
        status: "failed",
        error: message,
      });
    } catch (updateErr) {
      logScrapeError("db_mark_failed", updateErr, {
        scrapeRunId: scrapeRun.id,
        movieId: movie.id,
      });
    }

    const status =
      err instanceof GitHubConfigError
        ? 503
        : err instanceof GitHubApiError
          ? 502
          : 500;

    return NextResponse.json(
      {
        error: message,
        scrapeRunId: scrapeRun.id,
      },
      { status }
    );
  }
}
