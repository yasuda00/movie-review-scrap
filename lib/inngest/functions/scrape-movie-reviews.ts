import { db } from "@/prisma/db";
import { scrapeReviewsFromSource } from "@/lib/firecrawl";
import { inngest, movieReviewsScrapeRequested } from "@/lib/inngest/client";
import {
  REVIEW_SOURCES,
  createInitialSourceStatuses,
  type SourceStatuses,
} from "@/lib/reviews";

export const scrapeMovieReviews = inngest.createFunction(
  {
    id: "scrape-movie-reviews",
    triggers: [movieReviewsScrapeRequested],
  },
  async ({ event, step }) => {
    const { scrapeRunId, movieId } = event.data;

    const movie = await step.run("mark-run-started", async () => {
      const found = await db.orm.public.Movie.where({ id: movieId }).first();
      if (!found) {
        throw new Error(`Movie ${movieId} not found`);
      }

      await db.orm.public.ScrapeRun.where({ id: scrapeRunId }).updateFirst({
        status: "running",
        sourceStatuses: createInitialSourceStatuses("scraping"),
        error: null,
      });

      return {
        id: found.id,
        title: found.title,
        releaseYear: found.releaseYear,
        imdbId: found.imdbId,
      };
    });

    const sourceResults = await Promise.all(
      REVIEW_SOURCES.map((source) =>
        step.run(`scrape-${source}`, async () => {
          return scrapeReviewsFromSource(source, {
            title: movie.title,
            releaseYear: movie.releaseYear,
            imdbId: movie.imdbId,
          });
        })
      )
    );

    const summary = await step.run("persist-reviews", async () => {
      const sourceStatuses: SourceStatuses =
        createInitialSourceStatuses("failed");
      let totalReviews = 0;
      let succeededSources = 0;

      for (const result of sourceResults) {
        const succeeded = result.error === null;
        if (succeeded) succeededSources += 1;
        totalReviews += result.reviews.length;

        if (!succeeded) {
          console.error("[scrape-movie-reviews] source failed", {
            scrapeRunId,
            movieId: movie.id,
            title: movie.title,
            releaseYear: movie.releaseYear,
            source: result.source,
            url: result.url,
            error: result.error,
          });
        }

        sourceStatuses[result.source] = {
          status: succeeded ? "completed" : "failed",
          url: result.url,
          count: result.reviews.length,
          error: result.error,
        };
      }

      const finalStatus = succeededSources > 0 ? "completed" : "failed";
      const finalError =
        succeededSources === 0
          ? "Could not extract reviews from any of the four sources."
          : null;

      await db.transaction(async (tx) => {
        for (const result of sourceResults) {
          if (!result.url || result.reviews.length === 0) continue;

          for (const review of result.reviews) {
            await tx.orm.public.Review.create({
              movieId: movie.id,
              scrapeRunId,
              source: result.source,
              sourceUrl: result.url,
              author: review.author ?? null,
              title: review.title ?? null,
              rating: review.rating ?? null,
              content: review.content,
              publishedAt: review.publishedAt ?? null,
            });
          }
        }

        await tx.orm.public.ScrapeRun.where({ id: scrapeRunId }).updateFirst({
          status: finalStatus,
          sourceStatuses,
          error: finalError,
        });
      });

      return {
        scrapeRunId,
        movieId: movie.id,
        status: finalStatus,
        totalReviews,
        sourceStatuses,
      };
    });

    return summary;
  }
);
