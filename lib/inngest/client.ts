import { Inngest, eventType } from "inngest";
import { z } from "zod";
import { scrapeUrlSchema } from "@/lib/firecrawl";

export const inngest = new Inngest({
  id: "movie-review-scrap",
});

export const movieReviewScrapeRequested = eventType(
  "movie-review/scrape.requested",
  {
    schema: z.object({
      url: scrapeUrlSchema,
      requestedBy: z.string().min(1),
    }),
  }
);

export const movieReviewsScrapeRequested = eventType(
  "movie-reviews/scrape.requested",
  {
    schema: z.object({
      scrapeRunId: z.number().int().positive(),
      movieId: z.number().int().positive(),
      requestedBy: z.string().min(1),
    }),
  }
);
