import { z } from "zod";

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w342";

export class TmdbConfigError extends Error {
  constructor() {
    super(
      "TMDB credentials are not configured. Add TMDB_READ_ACCESS_TOKEN (or TMDB_API_KEY) to your .env file."
    );
    this.name = "TmdbConfigError";
  }
}

export class TmdbApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TmdbApiError";
    this.status = status;
  }
}

const tmdbSearchItemSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  release_date: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  vote_average: z.number().nullable().optional(),
});

const tmdbSearchResponseSchema = z.object({
  results: z.array(tmdbSearchItemSchema),
});

const tmdbMovieDetailSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  release_date: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  vote_average: z.number().nullable().optional(),
  imdb_id: z.string().nullable().optional(),
  external_ids: z
    .object({
      imdb_id: z.string().nullable().optional(),
    })
    .optional(),
});

const tmdbReviewItemSchema = z.object({
  author: z.string().nullable().optional(),
  author_details: z
    .object({
      username: z.string().nullable().optional(),
      rating: z.number().nullable().optional(),
    })
    .optional(),
  content: z.string(),
  created_at: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
});

const tmdbReviewsResponseSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(tmdbReviewItemSchema),
});

export interface TmdbMovieReview {
  author: string | null;
  rating: string | null;
  content: string;
  publishedAt: string | null;
  sourceUrl: string;
}

export interface TmdbMovieSummary {
  tmdbId: number;
  title: string;
  releaseYear: number | null;
  overview: string | null;
  posterPath: string | null;
  posterUrl: string | null;
  tmdbRating: number | null;
}

export interface TmdbMovieDetail extends TmdbMovieSummary {
  imdbId: string | null;
}

export function isTmdbConfigured(): boolean {
  return Boolean(
    process.env.TMDB_READ_ACCESS_TOKEN?.trim() ||
      process.env.TMDB_API_KEY?.trim()
  );
}

export function buildTmdbPosterUrl(posterPath: string | null): string | null {
  if (!posterPath) return null;
  return `${TMDB_IMAGE_BASE}${posterPath}`;
}

function parseReleaseYear(releaseDate?: string | null): number | null {
  if (!releaseDate) return null;
  const match = /^(\d{4})/.exec(releaseDate);
  return match ? Number(match[1]) : null;
}

function getAuthRequestConfig(path: string, params: Record<string, string>) {
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
  const apiKey = process.env.TMDB_API_KEY?.trim();

  if (!token && !apiKey) {
    throw new TmdbConfigError();
  }

  const url = new URL(`${TMDB_API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (apiKey) {
    url.searchParams.set("api_key", apiKey);
  }

  return { url: url.toString(), headers };
}

async function fetchTmdbJson(path: string, params: Record<string, string>) {
  const { url, headers } = getAuthRequestConfig(path, params);
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      cache: "no-store",
    });
  } catch (err) {
    console.error(
      "[tmdb]",
      JSON.stringify({
        stage: "network",
        path,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    throw err;
  }

  if (!response.ok) {
    console.error(
      "[tmdb]",
      JSON.stringify({ stage: "http_error", path, status: response.status })
    );
    throw new TmdbApiError(
      `TMDB request failed with status ${response.status}`,
      response.status
    );
  }

  return response.json();
}

export async function searchTmdbMovies(
  query: string
): Promise<TmdbMovieSummary[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const raw = await fetchTmdbJson("/search/movie", {
    query: trimmed,
    include_adult: "false",
    language: "en-US",
    page: "1",
  });

  const parsed = tmdbSearchResponseSchema.parse(raw);
  return parsed.results.slice(0, 12).map((item) => {
    const posterPath = item.poster_path ?? null;
    return {
      tmdbId: item.id,
      title: item.title,
      releaseYear: parseReleaseYear(item.release_date),
      overview: item.overview?.trim() || null,
      posterPath,
      posterUrl: buildTmdbPosterUrl(posterPath),
      tmdbRating:
        typeof item.vote_average === "number" && item.vote_average > 0
          ? Number(item.vote_average.toFixed(1))
          : null,
    };
  });
}

export async function getTmdbMovieDetails(
  tmdbId: number
): Promise<TmdbMovieDetail> {
  const raw = await fetchTmdbJson(`/movie/${tmdbId}`, {
    append_to_response: "external_ids",
    language: "en-US",
  });

  const item = tmdbMovieDetailSchema.parse(raw);
  const posterPath = item.poster_path ?? null;
  const imdbId = item.imdb_id?.trim() || item.external_ids?.imdb_id?.trim() || null;

  return {
    tmdbId: item.id,
    imdbId,
    title: item.title,
    releaseYear: parseReleaseYear(item.release_date),
    overview: item.overview?.trim() || null,
    posterPath,
    posterUrl: buildTmdbPosterUrl(posterPath),
    tmdbRating:
      typeof item.vote_average === "number" && item.vote_average > 0
        ? Number(item.vote_average.toFixed(1))
        : null,
  };
}

export function buildTmdbReviewsPageUrl(tmdbId: number): string {
  return `https://www.themoviedb.org/movie/${tmdbId}/reviews`;
}

export async function getTmdbMovieReviews(
  tmdbId: number,
  maxPages = 5
): Promise<TmdbMovieReview[]> {
  const defaultUrl = buildTmdbReviewsPageUrl(tmdbId);
  const collected: TmdbMovieReview[] = [];
  const seen = new Set<string>();

  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= maxPages) {
    const raw = await fetchTmdbJson(`/movie/${tmdbId}/reviews`, {
      language: "en-US",
      page: String(page),
    });
    const parsed = tmdbReviewsResponseSchema.parse(raw);
    totalPages = parsed.total_pages;

    for (const item of parsed.results) {
      const content = item.content.trim();
      if (content.length < 15) continue;

      const dedupeKey = content.slice(0, 120).toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const ratingVal = item.author_details?.rating;
      const author =
        item.author?.trim() || item.author_details?.username?.trim() || null;
      const publishedAt = item.created_at?.slice(0, 10) || null;

      collected.push({
        author,
        rating:
          typeof ratingVal === "number" && Number.isFinite(ratingVal)
            ? `${ratingVal}/10`
            : null,
        content,
        publishedAt,
        sourceUrl: item.url?.trim() || defaultUrl,
      });
    }

    if (parsed.results.length === 0) break;
    page += 1;
  }

  return collected;
}
