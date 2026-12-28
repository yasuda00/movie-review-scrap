import { Firecrawl } from "firecrawl";
import { z } from "zod";

export const scrapeUrlSchema = z.httpUrl(
  "Please provide a valid http(s) URL"
);

export const scrapeRequestSchema = z.object({
  url: scrapeUrlSchema,
});

export type ScrapeRequest = z.infer<typeof scrapeRequestSchema>;

export interface ScrapedReviewPage {
  url: string;
  title: string | null;
  description: string | null;
  markdown: string;
  statusCode: number | null;
}

let client: Firecrawl | null = null;

export function getFirecrawlClient(): Firecrawl {
  if (!client) {
    client = new Firecrawl({
      apiKey: process.env.FIRECRAWL_API_KEY,
    });
  }
  return client;
}

export async function scrapeMovieReviewPage(
  url: string
): Promise<ScrapedReviewPage> {
  const doc = await getFirecrawlClient().scrape(url, {
    formats: ["markdown"],
  });

  return {
    url: doc.metadata?.sourceURL ?? doc.metadata?.url ?? url,
    title: doc.metadata?.title ?? null,
    description: doc.metadata?.description ?? null,
    markdown: doc.markdown ?? "",
    statusCode: doc.metadata?.statusCode ?? null,
  };
}
