import { Firecrawl, SdkError } from "firecrawl";
import { z } from "zod";
import {
  REVIEW_SOURCE_META,
  extractedReviewsPayloadSchema,
  pickBestSourceUrl,
  type ExtractedReviewItem,
  type MovieTarget,
  type ReviewSource,
} from "@/lib/reviews";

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

export interface SourceScrapeResult {
  source: ReviewSource;
  url: string | null;
  reviews: ExtractedReviewItem[];
  error: string | null;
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

export async function discoverSourceReviewUrl(
  source: ReviewSource,
  movie: MovieTarget
): Promise<string | null> {
  if (source === "imdb" && movie.imdbId) {
    return `https://www.imdb.com/title/${movie.imdbId}/reviews/`;
  }

  const meta = REVIEW_SOURCE_META[source];
  const yearPart = movie.releaseYear ? ` ${movie.releaseYear}` : "";
  const query = `"${movie.title}"${yearPart} ${meta.searchHint}`;

  const searchData = await getFirecrawlClient().search(query, {
    includeDomains: [meta.domain],
    limit: 5,
  });

  const candidates = (searchData.web ?? []).flatMap((item) => {
    if ("url" in item && typeof item.url === "string") {
      return [
        {
          url: item.url,
          title: "title" in item ? (item.title ?? null) : null,
          description: "description" in item ? (item.description ?? null) : null,
        },
      ];
    }
    if ("metadata" in item && item.metadata) {
      const url = item.metadata.sourceURL ?? item.metadata.url ?? null;
      if (url) {
        return [
          {
            url,
            title: item.metadata.title ?? null,
            description: item.metadata.description ?? null,
          },
        ];
      }
    }
    return [];
  });

  const picked = pickBestSourceUrl(source, candidates, movie);
  if (!picked) {
    console.error("[firecrawl:discover] no matching review URL", {
      source,
      movie: { title: movie.title, releaseYear: movie.releaseYear },
      query,
      candidateCount: candidates.length,
      candidateUrls: candidates.map((c) => c.url),
    });
  }

  return picked;
}

function cleanExtractedReviews(
  items: ExtractedReviewItem[]
): ExtractedReviewItem[] {
  const seen = new Set<string>();
  const cleaned: ExtractedReviewItem[] = [];

  for (const item of items) {
    const content = item.content.trim();
    if (content.length < 15) continue;

    const dedupeKey = content.slice(0, 120).toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    cleaned.push({
      author: item.author?.trim() || null,
      title: item.title?.trim() || null,
      rating: item.rating?.trim() || null,
      content,
      publishedAt: item.publishedAt?.trim() || null,
    });

    if (cleaned.length >= 12) break;
  }

  return cleaned;
}

function truncateForLog(value: unknown, maxLen = 300): string | null {
  if (value === undefined || value === null) return null;
  try {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
  } catch {
    return String(value).slice(0, maxLen);
  }
}

export async function scrapeReviewsFromSource(
  source: ReviewSource,
  movie: MovieTarget
): Promise<SourceScrapeResult> {
  const meta = REVIEW_SOURCE_META[source];
  let discoveredUrl: string | null = null;

  try {
    discoveredUrl = await discoverSourceReviewUrl(source, movie);
    if (!discoveredUrl) {
      return {
        source,
        url: null,
        reviews: [],
        error: `No ${meta.label} review page found for "${movie.title}".`,
      };
    }

    const url = discoveredUrl;
    const yearLabel = movie.releaseYear ? ` (${movie.releaseYear})` : "";
    const prompt = [
      `Extract up to 12 distinct user or critic reviews for the movie "${movie.title}"${yearLabel} from this ${meta.label} page.`,
      "For each review, return the reviewer's author name (if shown), review headline/title (if shown), rating/score as written on the page (e.g. '8/10', '4/5', '90/100', 'Fresh', 'Rotten'), the review body text, and the published date (if shown).",
      "Ignore navigation, ads, related movies, cast bios, and site chrome. Only include actual movie reviews.",
    ].join(" ");

    const doc = await getFirecrawlClient().scrape(url, {
      formats: [
        {
          type: "json",
          schema: extractedReviewsPayloadSchema,
          prompt,
        },
      ],
      onlyMainContent: true,
      proxy: "auto",
      timeout: 45000,
    });

    const docMeta = {
      requestedUrl: url,
      finalUrl: doc.metadata?.url ?? null,
      statusCode: doc.metadata?.statusCode ?? null,
      proxyUsed: doc.metadata?.proxyUsed ?? null,
      pageTitle: doc.metadata?.title ?? null,
      scrapeId: doc.metadata?.scrapeId ?? null,
      metadataError: doc.metadata?.error ?? null,
      warning: doc.warning ?? null,
    };

    const detailSuffix = [
      docMeta.statusCode ? `HTTP ${docMeta.statusCode}` : null,
      docMeta.metadataError,
      docMeta.warning,
    ]
      .filter(Boolean)
      .join(" — ");

    const parsed = extractedReviewsPayloadSchema.safeParse(doc.json);
    if (!parsed.success) {
      console.error("[firecrawl:scrape] schema parse failed", {
        source,
        movie: { title: movie.title, releaseYear: movie.releaseYear },
        ...docMeta,
        jsonType: doc.json === null ? "null" : typeof doc.json,
        jsonPreview: truncateForLog(doc.json),
        issues: parsed.error.issues.slice(0, 5),
      });

      return {
        source,
        url,
        reviews: [],
        error: detailSuffix
          ? `Could not extract structured reviews from ${meta.label} (${detailSuffix}).`
          : `Could not extract structured reviews from ${meta.label}.`,
      };
    }

    const reviews = cleanExtractedReviews(parsed.data.reviews);
    if (reviews.length === 0) {
      console.error("[firecrawl:scrape] zero reviews after extraction", {
        source,
        movie: { title: movie.title, releaseYear: movie.releaseYear },
        ...docMeta,
        rawReviewCount: parsed.data.reviews.length,
      });
    }

    return {
      source,
      url,
      reviews,
      error:
        reviews.length === 0
          ? detailSuffix
            ? `No reviews were found on the ${meta.label} page (${detailSuffix}).`
            : `No reviews were found on the ${meta.label} page.`
          : null,
    };
  } catch (err) {
    const isSdkError = err instanceof SdkError;
    const message =
      err instanceof Error ? err.message : `Failed to scrape ${meta.label}`;

    console.error("[firecrawl:scrape] exception", {
      source,
      movie: { title: movie.title, releaseYear: movie.releaseYear },
      url: discoveredUrl,
      errorName: err instanceof Error ? err.name : typeof err,
      message,
      status: isSdkError ? (err.status ?? null) : null,
      code: isSdkError ? (err.code ?? null) : null,
      requestId: isSdkError ? (err.requestId ?? null) : null,
      jobId: isSdkError ? (err.jobId ?? null) : null,
      details: isSdkError ? truncateForLog(err.details) : null,
    });

    const sdkTag = isSdkError
      ? [err.status ? `HTTP ${err.status}` : null, err.code]
          .filter(Boolean)
          .join(" ")
      : "";

    return {
      source,
      url: discoveredUrl,
      reviews: [],
      error: sdkTag ? `${message} (${sdkTag})` : message,
    };
  }
}
