import { scrapeMovieReview } from "@/lib/inngest/functions/scrape-movie-review";
import { scrapeMovieReviews } from "@/lib/inngest/functions/scrape-movie-reviews";

export const inngestFunctions = [scrapeMovieReview, scrapeMovieReviews];
