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
