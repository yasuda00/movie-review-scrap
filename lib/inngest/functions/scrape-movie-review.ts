import { scrapeMovieReviewPage } from "@/lib/firecrawl";
import { inngest, movieReviewScrapeRequested } from "@/lib/inngest/client";

export const scrapeMovieReview = inngest.createFunction(
  {
    id: "scrape-movie-review",
    triggers: [movieReviewScrapeRequested],
  },
  async ({ event, step }) => {
    const result = await step.run("firecrawl-scrape", async () => {
      return scrapeMovieReviewPage(event.data.url);
    });

    return {
      requestedBy: event.data.requestedBy,
      ...result,
    };
  }
);
