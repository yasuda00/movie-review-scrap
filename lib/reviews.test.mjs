import assert from "node:assert/strict";
import test from "node:test";
import {
  REVIEW_SOURCES,
  createInitialSourceStatuses,
  pickBestSourceUrl,
} from "./reviews.ts";
import {
  GitHubConfigError,
  dispatchScrapeWorkflow,
  getGitHubWorkflowConfig,
} from "./github.ts";
import {
  computeFinalRunState,
  dedupeReviews,
  parseCliArgs,
} from "../scripts/scrape-utils.mjs";

test("pickBestSourceUrl rejects wrong-year Rotten Tomatoes reviews URL in favor of matching movie", () => {
  const picked = pickBestSourceUrl(
    "rotten_tomatoes",
    [
      {
        url: "https://www.rottentomatoes.com/m/parasite_1982/reviews/all-audience",
        title: "Parasite (1982) - Audience Reviews",
      },
      {
        url: "https://www.rottentomatoes.com/m/parasite_2019",
        title: "Parasite (2019) | Rotten Tomatoes",
      },
    ],
    { releaseYear: 2019 }
  );

  assert.equal(
    picked,
    "https://www.rottentomatoes.com/m/parasite_2019/reviews"
  );
});

test("pickBestSourceUrl normalizes Rotten Tomatoes movie URL to /reviews", () => {
  const picked = pickBestSourceUrl(
    "rotten_tomatoes",
    ["https://www.rottentomatoes.com/m/parasite_2019/reviews/all-critics"],
    { releaseYear: 2019 }
  );

  assert.equal(picked, "https://www.rottentomatoes.com/m/parasite_2019/reviews");
});

test("pickBestSourceUrl prefers canonical Letterboxd film page over user review path", () => {
  const picked = pickBestSourceUrl(
    "letterboxd",
    [
      "https://letterboxd.com/jasongg/film/parasite-2019/reviews/",
      "https://letterboxd.com/film/parasite-2019/",
    ],
    { releaseYear: 2019 }
  );

  assert.equal(picked, "https://letterboxd.com/film/parasite-2019/reviews/");
});

test("createInitialSourceStatuses preserves completed TMDB status while queueing scrapers", () => {
  const statuses = createInitialSourceStatuses("pending", {
    status: "completed",
    url: "https://www.themoviedb.org/movie/496243/reviews",
    count: 3,
    error: null,
  });

  assert.equal(statuses.tmdb.status, "completed");
  assert.equal(statuses.tmdb.count, 3);
  assert.equal(statuses.imdb.status, "pending");
  assert.equal(statuses.letterboxd.status, "pending");
});

test("dedupeReviews strips short/duplicate entries and enforces cap", () => {
  const result = dedupeReviews(
    [
      { content: "Too short" },
      { content: "A genuinely gripping thriller from start to finish.", author: " Alice " },
      { content: "A genuinely gripping   thriller from start to finish.", author: "Dup" },
      { content: "Another distinct review with plenty of detail to keep.", rating: "9/10" },
    ],
    2
  );

  assert.equal(result.length, 2);
  assert.equal(result[0].author, "Alice");
  assert.equal(result[1].rating, "9/10");
});

test("computeFinalRunState marks unfinished sources failed and completes run when at least one succeeded", () => {
  const finalized = computeFinalRunState(
    {
      tmdb: { status: "completed", url: "https://themoviedb.org/movie/1/reviews", count: 2, error: null },
      imdb: { status: "completed", url: "https://imdb.com/title/tt1/reviews/", count: 10, error: null },
      rotten_tomatoes: { status: "scraping", url: null, count: 0, error: null },
      metacritic: { status: "failed", url: null, count: 0, error: "403" },
    },
    REVIEW_SOURCES
  );

  assert.equal(finalized.status, "completed");
  assert.equal(finalized.error, null);
  assert.equal(finalized.succeededSources, 2);
  assert.equal(finalized.sourceStatuses.rotten_tomatoes.status, "failed");
  assert.equal(finalized.sourceStatuses.letterboxd.status, "failed");
});

test("parseCliArgs parses --key value flags", () => {
  assert.deepEqual(
    parseCliArgs(["--scrape-run-id", "42", "--movie-id", "7", "--source", "imdb"]),
    { "scrape-run-id": "42", "movie-id": "7", source: "imdb" }
  );
});

test("dispatchScrapeWorkflow validates config and posts workflow_dispatch payload", async (t) => {
  const prevToken = process.env.GITHUB_TOKEN;
  const prevRepo = process.env.GITHUB_REPO;
  const prevWf = process.env.GITHUB_WORKFLOW_ID;
  const prevRef = process.env.GITHUB_WORKFLOW_REF;
  const originalFetch = globalThis.fetch;

  t.after(() => {
    if (prevToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevToken;
    if (prevRepo === undefined) delete process.env.GITHUB_REPO;
    else process.env.GITHUB_REPO = prevRepo;
    if (prevWf === undefined) delete process.env.GITHUB_WORKFLOW_ID;
    else process.env.GITHUB_WORKFLOW_ID = prevWf;
    if (prevRef === undefined) delete process.env.GITHUB_WORKFLOW_REF;
    else process.env.GITHUB_WORKFLOW_REF = prevRef;
    globalThis.fetch = originalFetch;
  });

  delete process.env.GITHUB_TOKEN;
  assert.throws(() => getGitHubWorkflowConfig(), GitHubConfigError);

  process.env.GITHUB_TOKEN = "ghp_test_token";
  process.env.GITHUB_REPO = "yasuda00/movie-review-scrap";
  process.env.GITHUB_WORKFLOW_ID = "scrape-reviews.yml";
  process.env.GITHUB_WORKFLOW_REF = "main";

  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return new Response(null, { status: 204 });
  };

  await dispatchScrapeWorkflow({ scrapeRunId: 12, movieId: 34 });

  assert.equal(
    captured.url,
    "https://api.github.com/repos/yasuda00/movie-review-scrap/actions/workflows/scrape-reviews.yml/dispatches"
  );
  assert.equal(captured.init.method, "POST");
  assert.deepEqual(JSON.parse(captured.init.body), {
    ref: "main",
    inputs: {
      scrape_run_id: "12",
      movie_id: "34",
    },
  });
});
