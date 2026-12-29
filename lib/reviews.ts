import { z } from "zod";

export const SCRAPE_SOURCES = [
  "imdb",
  "rotten_tomatoes",
  "metacritic",
  "letterboxd",
] as const;

export type ScrapeSource = (typeof SCRAPE_SOURCES)[number];

export const REVIEW_SOURCES = ["tmdb", ...SCRAPE_SOURCES] as const;

export type ReviewSource = (typeof REVIEW_SOURCES)[number];

export const REVIEW_SOURCE_META: Record<
  ReviewSource,
  { label: string; domain: string; searchHint: string }
> = {
  tmdb: {
    label: "TMDB",
    domain: "themoviedb.org",
    searchHint: "reviews",
  },
  imdb: {
    label: "IMDb",
    domain: "imdb.com",
    searchHint: "user reviews",
  },
  rotten_tomatoes: {
    label: "Rotten Tomatoes",
    domain: "rottentomatoes.com",
    searchHint: "reviews",
  },
  metacritic: {
    label: "Metacritic",
    domain: "metacritic.com",
    searchHint: "user reviews",
  },
  letterboxd: {
    label: "Letterboxd",
    domain: "letterboxd.com",
    searchHint: "reviews",
  },
};

export type SourceScrapeState = "pending" | "scraping" | "completed" | "failed";

export type SourceStatus = {
  status: SourceScrapeState;
  url: string | null;
  count: number;
  error: string | null;
};

export type SourceStatuses = Record<ReviewSource, SourceStatus>;

export function createInitialSourceStatuses(
  initialState: SourceScrapeState = "pending",
  tmdbStatus?: SourceStatus
): SourceStatuses {
  return {
    tmdb: tmdbStatus ?? {
      status: initialState,
      url: null,
      count: 0,
      error: null,
    },
    imdb: { status: initialState, url: null, count: 0, error: null },
    rotten_tomatoes: { status: initialState, url: null, count: 0, error: null },
    metacritic: { status: initialState, url: null, count: 0, error: null },
    letterboxd: { status: initialState, url: null, count: 0, error: null },
  };
}

export const extractedReviewItemSchema = z.object({
  author: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  rating: z.string().nullable().optional(),
  content: z.string().min(1),
  publishedAt: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
});

export const extractedReviewsPayloadSchema = z.object({
  reviews: z.array(extractedReviewItemSchema),
});

export type ExtractedReviewItem = z.infer<typeof extractedReviewItemSchema>;

export interface MovieTarget {
  title: string;
  releaseYear: number | null;
  imdbId: string | null;
}

export function normalizeReviewUrl(
  source: ReviewSource,
  rawUrl: string
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  const path = parsed.pathname.replace(/\/+$/, "");

  if (source === "imdb") {
    const titleMatch = /^(\/title\/tt\d+)/i.exec(path);
    if (titleMatch) {
      return `https://www.imdb.com${titleMatch[1]}/reviews/`;
    }
    return parsed.toString();
  }

  if (source === "rotten_tomatoes") {
    const movieMatch = /^(\/m\/[^/]+)/i.exec(path);
    if (movieMatch) {
      return `https://www.rottentomatoes.com${movieMatch[1]}/reviews`;
    }
    return parsed.toString();
  }

  if (source === "metacritic") {
    const movieMatch = /^(\/movie\/[^/]+)/i.exec(path);
    if (movieMatch && !path.toLowerCase().includes("reviews")) {
      return `https://www.metacritic.com${movieMatch[1]}/user-reviews/`;
    }
    return parsed.toString();
  }

  if (source === "letterboxd") {
    const filmMatch = /^(\/film\/[^/]+)/i.exec(path);
    if (filmMatch && !path.toLowerCase().includes("/reviews")) {
      return `https://letterboxd.com${filmMatch[1]}/reviews/`;
    }
    return parsed.toString();
  }

  return parsed.toString();
}

export interface SourceUrlCandidate {
  url: string;
  title?: string | null;
  description?: string | null;
}

function extractYears(text: string): number[] {
  const matches = text.matchAll(/(?:^|[^0-9])(19\d{2}|20\d{2})(?=$|[^0-9])/g);
  return Array.from(matches, (m) => Number(m[1]));
}

export function pickBestSourceUrl(
  source: ReviewSource,
  candidatesInput: Array<string | SourceUrlCandidate>,
  movie?: Pick<MovieTarget, "releaseYear">
): string | null {
  const expectedDomain = REVIEW_SOURCE_META[source].domain;
  const candidates = candidatesInput
    .map((entry) => (typeof entry === "string" ? { url: entry } : entry))
    .flatMap((entry) => {
      try {
        const parsed = new URL(entry.url);
        const host = parsed.hostname.toLowerCase();
        if (host !== expectedDomain && !host.endsWith(`.${expectedDomain}`)) {
          return [];
        }
        return [{ ...entry, parsed }];
      } catch {
        return [];
      }
    });

  if (candidates.length === 0) return null;

  const rootPatterns: Record<ReviewSource, RegExp> = {
    tmdb: /^\/movie\/\d+/i,
    imdb: /^\/title\/tt\d+/i,
    rotten_tomatoes: /^\/m\/[^/]+/i,
    metacritic: /^\/movie\/[^/]+/i,
    letterboxd: /^\/film\/[^/]+/i,
  };

  const reviewPatterns: Record<ReviewSource, RegExp> = {
    tmdb: /^\/movie\/\d+\/reviews/i,
    imdb: /^\/title\/tt\d+\/reviews/i,
    rotten_tomatoes: /^\/m\/[^/]+\/reviews/i,
    metacritic: /^\/movie\/[^/]+\/(user|critic)-reviews/i,
    letterboxd: /^\/film\/[^/]+\/reviews/i,
  };

  const targetYear = movie?.releaseYear ?? null;

  const scored = candidates.map((candidate, index) => {
    const pathname = candidate.parsed.pathname;
    let score = 0;

    if (rootPatterns[source].test(pathname)) score += 10;
    if (reviewPatterns[source].test(pathname)) score += 2;

    if (targetYear !== null) {
      const pathYears = extractYears(pathname);
      if (pathYears.length > 0) {
        if (pathYears.includes(targetYear)) {
          score += 20;
        } else if (pathYears.every((y) => Math.abs(y - targetYear) > 1)) {
          score -= 50;
        }
      } else {
        const metaYears = extractYears(
          `${candidate.title ?? ""} ${candidate.description ?? ""}`
        );
        if (metaYears.includes(targetYear)) {
          score += 10;
        } else if (
          metaYears.length > 0 &&
          metaYears.every((y) => Math.abs(y - targetYear) > 1)
        ) {
          score -= 15;
        }
      }
    }

    return { candidate, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return normalizeReviewUrl(source, scored[0].candidate.url);
}
