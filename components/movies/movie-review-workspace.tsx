"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  Alert,
  Button,
  Card,
  Chip,
  SearchField,
  Separator,
  Spinner,
  Surface,
  Tabs,
  toast,
} from "@heroui/react";
import {
  REVIEW_SOURCES,
  REVIEW_SOURCE_META,
  type ReviewSource,
  type SourceStatuses,
} from "@/lib/reviews";
import type { TmdbMovieSummary } from "@/lib/tmdb";

interface MovieRecord {
  id: number;
  tmdbId: number;
  imdbId: string | null;
  title: string;
  releaseYear: number | null;
  overview: string | null;
  posterUrl: string | null;
  tmdbRating: number | null;
}

interface ReviewRecord {
  id: number;
  source: string;
  sourceUrl: string;
  author: string | null;
  title: string | null;
  rating: string | null;
  content: string;
  publishedAt: string | null;
  createdAt: string;
}

interface ScrapeRunSummary {
  id: number;
  status: string;
  sourceStatuses: SourceStatuses;
  error: string | null;
  totalReviews: number;
  createdAt: string;
  updatedAt: string;
  movie: MovieRecord;
}

interface ScrapeRunDetail {
  id: number;
  status: string;
  sourceStatuses: SourceStatuses;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  movie: MovieRecord;
  reviews: ReviewRecord[];
}

function statusColor(status: string): "default" | "accent" | "success" | "warning" | "danger" {
  switch (status) {
    case "completed":
      return "success";
    case "running":
    case "scraping":
      return "accent";
    case "queued":
    case "pending":
      return "warning";
    case "failed":
      return "danger";
    default:
      return "default";
  }
}

function formatShortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export function MovieReviewWorkspace({
  tmdbConfigured,
}: {
  tmdbConfigured: boolean;
}) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<TmdbMovieSummary[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [scrapingTmdbId, setScrapingTmdbId] = useState<number | null>(null);
  const [recentRuns, setRecentRuns] = useState<ScrapeRunSummary[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);

  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [activeRun, setActiveRun] = useState<ScrapeRunDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadRecentRuns = useCallback(async () => {
    try {
      const res = await fetch("/api/movies/scrapes", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { runs?: ScrapeRunSummary[] };
      const list = data.runs ?? [];
      setRecentRuns(list);
      setSelectedRunId((prev) => prev ?? list[0]?.id ?? null);
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  const loadRunDetail = useCallback(async (runId: number, silent = false) => {
    if (!silent) setLoadingDetail(true);
    try {
      const res = await fetch(`/api/movies/scrapes/${runId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { run?: ScrapeRunDetail };
      if (data.run) {
        setActiveRun(data.run);
      }
    } finally {
      if (!silent) setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentRuns();
  }, [loadRecentRuns]);

  useEffect(() => {
    if (selectedRunId === null) {
      return;
    }
    let cancelled = false;
    async function fetchDetail(runId: number) {
      setLoadingDetail(true);
      try {
        const res = await fetch(`/api/movies/scrapes/${runId}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { run?: ScrapeRunDetail };
        if (data.run && !cancelled) {
          setActiveRun(data.run);
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    }
    void fetchDetail(selectedRunId);
    return () => {
      cancelled = true;
    };
  }, [selectedRunId]);

  const isRunActive =
    activeRun?.status === "queued" || activeRun?.status === "running";

  useEffect(() => {
    if (!selectedRunId || !isRunActive) return;
    const timer = setInterval(() => {
      void loadRunDetail(selectedRunId, true);
      void loadRecentRuns();
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedRunId, isRunActive, loadRunDetail, loadRecentRuns]);

  async function handleSearch(e?: FormEvent) {
    e?.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasSearched(false);
      setSearchError(null);
      return;
    }

    setSearching(true);
    setSearchError(null);
    setHasSearched(true);

    try {
      const res = await fetch(
        `/api/movies/search?q=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as {
        movies?: TmdbMovieSummary[];
        error?: string;
      };

      if (!res.ok) {
        setResults([]);
        setSearchError(data.error ?? "Search failed.");
        return;
      }

      setResults(data.movies ?? []);
    } catch {
      setResults([]);
      setSearchError("Network error while searching TMDB.");
    } finally {
      setSearching(false);
    }
  }

  async function handleStartScrape(tmdbId: number, title: string) {
    setScrapingTmdbId(tmdbId);
    try {
      const res = await fetch("/api/movies/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId }),
      });
      const data = (await res.json()) as {
        scrapeRunId?: number;
        error?: string;
      };

      if (!res.ok || !data.scrapeRunId) {
        toast.danger("Could not start scrape", {
          description: data.error ?? "Please try again.",
        });
        return;
      }

      toast.success("Scrape queued", {
        description: `Saved TMDB reviews for "${title}" and dispatched GitHub Actions for IMDb, Rotten Tomatoes, Metacritic, and Letterboxd.`,
      });

      setSelectedRunId(data.scrapeRunId);
      await Promise.all([loadRecentRuns(), loadRunDetail(data.scrapeRunId)]);
    } catch {
      toast.danger("Could not start scrape", {
        description: "Network error while enqueueing scrape job.",
      });
    } finally {
      setScrapingTmdbId(null);
    }
  }

  const reviewsBySource = useMemo(() => {
    const map: Record<ReviewSource, ReviewRecord[]> = {
      tmdb: [],
      imdb: [],
      rotten_tomatoes: [],
      metacritic: [],
      letterboxd: [],
    };
    for (const review of activeRun?.reviews ?? []) {
      if (review.source in map) {
        map[review.source as ReviewSource].push(review);
      }
    }
    return map;
  }, [activeRun]);

  return (
    <div className="flex flex-col gap-6">
      {!tmdbConfigured ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>TMDB API token required for movie search</Alert.Title>
            <Alert.Description>
              Add <code className="font-mono text-xs">TMDB_READ_ACCESS_TOKEN</code> (or{" "}
              <code className="font-mono text-xs">TMDB_API_KEY</code>) to your{" "}
              <code className="font-mono text-xs">.env</code> file and restart the server to search movies via TMDB.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      <Card>
        <Card.Header>
          <Card.Title>Search Movies</Card.Title>
          <Card.Description>
            Search via TMDB to save free TMDB reviews immediately and scrape IMDb, Rotten Tomatoes, Metacritic, and Letterboxd in parallel.
          </Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={handleSearch}
          >
            <SearchField
              aria-label="Search movies"
              className="flex-1"
              name="movie-search"
              value={query}
              onChange={(val) => {
                setQuery(val);
                if (!val.trim()) {
                  setResults([]);
                  setHasSearched(false);
                  setSearchError(null);
                }
              }}
              onSubmit={() => {
                void handleSearch();
              }}
            >
              <SearchField.Group className="w-full">
                <SearchField.SearchIcon />
                <SearchField.Input
                  className="w-full"
                  placeholder="Search by movie title (e.g., Interstellar, Parasite, Dune)..."
                />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>

            <Button
              isDisabled={!tmdbConfigured || query.trim().length < 2}
              isPending={searching}
              type="submit"
              variant="primary"
            >
              {({ isPending }) => (
                <>
                  {isPending ? <Spinner color="current" size="sm" /> : null}
                  {isPending ? "Searching..." : "Search"}
                </>
              )}
            </Button>
          </form>

          {searchError ? (
            <Alert status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Search failed</Alert.Title>
                <Alert.Description>{searchError}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}

          {results.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((movie) => {
                const isScraping = scrapingTmdbId === movie.tmdbId;
                return (
                  <Surface
                    key={movie.tmdbId}
                    className="flex gap-3 rounded-xl border border-border p-3"
                    variant="secondary"
                  >
                    <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-lg bg-default">
                      {movie.posterUrl ? (
                        <Image
                          alt={movie.title}
                          className="object-cover"
                          fill
                          sizes="64px"
                          src={movie.posterUrl}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-muted">
                          No poster
                        </div>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div>
                        <p className="line-clamp-1 text-sm font-semibold text-foreground">
                          {movie.title}
                        </p>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          <span>{movie.releaseYear ?? "Unknown year"}</span>
                          {movie.tmdbRating !== null ? (
                            <Chip size="sm" variant="soft">
                              TMDB {movie.tmdbRating}
                            </Chip>
                          ) : null}
                        </div>
                        {movie.overview ? (
                          <p className="mt-1 line-clamp-2 text-xs text-muted">
                            {movie.overview}
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <Button
                          isPending={isScraping}
                          size="sm"
                          variant="secondary"
                          onPress={() =>
                            void handleStartScrape(movie.tmdbId, movie.title)
                          }
                        >
                          {({ isPending }) => (
                            <>
                              {isPending ? (
                                <Spinner color="current" size="sm" />
                              ) : null}
                              {isPending ? "Queueing..." : "Scrape Reviews"}
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </Surface>
                );
              })}
            </div>
          ) : hasSearched && !searching && !searchError ? (
            <p className="text-sm text-muted">
              No movies matched &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : null}
        </Card.Content>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <Card.Header>
            <Card.Title>Recent Scrapes</Card.Title>
            <Card.Description>
              Select a run to inspect extracted reviews.
            </Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-2">
            {loadingRuns ? (
              <div className="flex items-center gap-2 py-4 text-sm text-muted">
                <Spinner size="sm" />
                <span>Loading history...</span>
              </div>
            ) : recentRuns.length === 0 ? (
              <p className="py-4 text-sm text-muted">
                No scrapes yet. Search for a movie above to pull reviews across all platforms.
              </p>
            ) : (
              recentRuns.map((run) => {
                const selected = run.id === selectedRunId;
                return (
                  <button
                    key={run.id}
                    className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? "border-accent bg-accent/10"
                        : "border-border hover:bg-default/50"
                    }`}
                    type="button"
                    onClick={() => setSelectedRunId(run.id)}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {run.movie.title}
                        {run.movie.releaseYear
                          ? ` (${run.movie.releaseYear})`
                          : ""}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {run.totalReviews} review{run.totalReviews === 1 ? "" : "s"} ·{" "}
                        {formatShortDate(run.createdAt)}
                      </p>
                    </div>
                    <Chip
                      color={statusColor(run.status)}
                      size="sm"
                      variant="soft"
                    >
                      {run.status}
                    </Chip>
                  </button>
                );
              })
            )}
          </Card.Content>
        </Card>

        <Card className="lg:col-span-8">
          <Card.Header className="flex flex-row items-start justify-between gap-4">
            <div className="min-w-0">
              <Card.Title>
                {activeRun
                  ? `${activeRun.movie.title}${
                      activeRun.movie.releaseYear
                        ? ` (${activeRun.movie.releaseYear})`
                        : ""
                    }`
                  : "Review Results"}
              </Card.Title>
              <Card.Description>
                {activeRun
                  ? `${activeRun.reviews.length} review${
                      activeRun.reviews.length === 1 ? "" : "s"
                    } collected across ${REVIEW_SOURCES.length} platforms`
                  : "Pick a movie scrape from the left or start a new one above."}
              </Card.Description>
            </div>
            {activeRun ? (
              <div className="flex shrink-0 items-center gap-2">
                <Chip
                  color={statusColor(activeRun.status)}
                  size="sm"
                  variant="soft"
                >
                  {isRunActive ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Spinner color="current" size="sm" />
                      {activeRun.status}
                    </span>
                  ) : (
                    activeRun.status
                  )}
                </Chip>
                <Button
                  isDisabled={isRunActive}
                  isPending={scrapingTmdbId === activeRun.movie.tmdbId}
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    void handleStartScrape(
                      activeRun.movie.tmdbId,
                      activeRun.movie.title
                    )
                  }
                >
                  Re-scrape
                </Button>
              </div>
            ) : null}
          </Card.Header>

          <Card.Content className="flex flex-col gap-4">
            {loadingDetail && !activeRun ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted">
                <Spinner size="sm" />
                <span>Loading scrape results...</span>
              </div>
            ) : !activeRun ? (
              <p className="py-8 text-sm text-muted">
                Reviews from TMDB, IMDb, Rotten Tomatoes, Metacritic, and Letterboxd will appear here.
              </p>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {REVIEW_SOURCES.map((source) => {
                    const meta = REVIEW_SOURCE_META[source];
                    const state = activeRun.sourceStatuses?.[source];
                    return (
                      <Surface
                        key={source}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border p-3"
                        variant="secondary"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {meta.label}
                          </p>
                          {state?.error ? (
                            <p
                              className="break-words text-xs text-danger"
                              title={state.error}
                            >
                              {state.error}
                            </p>
                          ) : null}
                          {state?.url ? (
                            <a
                              className="block truncate text-xs text-accent hover:underline"
                              href={state.url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              Open source page
                            </a>
                          ) : !state?.error ? (
                            <p className="text-xs text-muted">
                              {state?.status === "scraping" ||
                              state?.status === "pending"
                                ? "Waiting for GitHub Actions..."
                                : "No source URL"}
                            </p>
                          ) : null}
                        </div>
                        <Chip
                          color={statusColor(state?.status ?? "pending")}
                          size="sm"
                          variant="soft"
                        >
                          {state?.status === "completed"
                            ? `${state.count} found`
                            : state?.status ?? "pending"}
                        </Chip>
                      </Surface>
                    );
                  })}
                </div>

                {activeRun.error ? (
                  <Alert status="danger">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Title>Scrape error</Alert.Title>
                      <Alert.Description>{activeRun.error}</Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}

                <Separator />

                <Tabs className="w-full" defaultSelectedKey="all">
                  <Tabs.ListContainer>
                    <Tabs.List aria-label="Review sources">
                      <Tabs.Tab id="all">
                        All ({activeRun.reviews.length})
                        <Tabs.Indicator />
                      </Tabs.Tab>
                      {REVIEW_SOURCES.map((source) => (
                        <Tabs.Tab key={source} id={source}>
                          {REVIEW_SOURCE_META[source].label} ({" "}
                          {reviewsBySource[source].length})
                          <Tabs.Indicator />
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                  </Tabs.ListContainer>

                  <Tabs.Panel className="pt-4" id="all">
                    <ReviewList reviews={activeRun.reviews} />
                  </Tabs.Panel>
                  {REVIEW_SOURCES.map((source) => (
                    <Tabs.Panel key={source} className="pt-4" id={source}>
                      <ReviewList reviews={reviewsBySource[source]} />
                    </Tabs.Panel>
                  ))}
                </Tabs>
              </>
            )}
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}

function ReviewList({ reviews }: { reviews: ReviewRecord[] }) {
  if (reviews.length === 0) {
    return (
      <p className="py-4 text-sm text-muted">
        No reviews extracted for this selection yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {reviews.map((review) => {
        const sourceLabel =
          REVIEW_SOURCE_META[review.source as ReviewSource]?.label ??
          review.source;
        return (
          <Surface
            key={review.id}
            className="flex flex-col gap-2 rounded-xl border border-border p-4"
            variant="secondary"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Chip color="accent" size="sm" variant="soft">
                  {sourceLabel}
                </Chip>
                {review.rating ? (
                  <Chip color="success" size="sm" variant="soft">
                    {review.rating}
                  </Chip>
                ) : null}
                {review.author ? (
                  <span className="text-xs font-medium text-foreground">
                    {review.author}
                  </span>
                ) : null}
                {review.publishedAt ? (
                  <span className="text-xs text-muted">
                    · {review.publishedAt}
                  </span>
                ) : null}
              </div>
              <a
                className="text-xs text-accent hover:underline"
                href={review.sourceUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Source
              </a>
            </div>
            {review.title ? (
              <p className="text-sm font-semibold text-foreground">
                {review.title}
              </p>
            ) : null}
            <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
              {review.content}
            </p>
          </Surface>
        );
      })}
    </div>
  );
}
