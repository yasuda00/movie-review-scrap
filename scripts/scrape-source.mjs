import "dotenv/config";
import pg from "pg";
import { chromium } from "playwright";
import { SCRAPE_SOURCES, pickBestSourceUrl } from "../lib/reviews.ts";
import { dedupeReviews, parseCliArgs } from "./scrape-utils.mjs";

const { Pool } = pg;

const MAX_LOAD_MORE_CLICKS = Number(process.env.SCRAPE_MAX_PAGES || 12);
const MAX_REVIEWS_PER_SOURCE = Number(process.env.SCRAPE_MAX_REVIEWS || 150);
const NAV_TIMEOUT_MS = Number(process.env.SCRAPE_NAV_TIMEOUT_MS || 45_000);

async function updateSourceStatus(pool, scrapeRunId, source, sourceStatus) {
  await pool.query(
    `
    UPDATE "public"."ScrapeRun"
    SET
      "status" = CASE WHEN "status" = 'queued' THEN 'running' ELSE "status" END,
      "sourceStatuses" = jsonb_set(
        COALESCE("sourceStatuses"::jsonb, '{}'::jsonb),
        ARRAY[$2::text],
        $3::jsonb,
        true
      )::json,
      "updatedAt" = NOW()
    WHERE "id" = $1
    `,
    [scrapeRunId, source, JSON.stringify(sourceStatus)]
  );
}

async function upsertSourceReviews(pool, { movieId, scrapeRunId, source, fallbackUrl, reviews }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `DELETE FROM "public"."Review" WHERE "scrapeRunId" = $1 AND "source" = $2`,
      [scrapeRunId, source]
    );

    for (const review of reviews) {
      await client.query(
        `
        INSERT INTO "public"."Review" (
          "movieId",
          "scrapeRunId",
          "source",
          "sourceUrl",
          "author",
          "title",
          "rating",
          "content",
          "publishedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `,
        [
          movieId,
          scrapeRunId,
          source,
          review.sourceUrl || fallbackUrl,
          review.author,
          review.title,
          review.rating,
          review.content,
          review.publishedAt,
        ]
      );
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function dismissConsentIfPresent(page) {
  const selectors = [
    'button:has-text("Accept All")',
    'button:has-text("Accept all")',
    'button:has-text("Accept")',
    'button:has-text("I Agree")',
    '#onetrust-accept-btn-handler',
  ];
  for (const selector of selectors) {
    try {
      const btn = page.locator(selector).first();
      if (await btn.isVisible({ timeout: 1000 })) {
        await btn.click({ timeout: 2000 });
        await page.waitForTimeout(500);
        return;
      }
    } catch {
      // ignore missing/unclickable banners
    }
  }
}

async function discoverSourceUrl(page, source, movie) {
  if (source === "imdb" && movie.imdbId) {
    return `https://www.imdb.com/title/${movie.imdbId}/reviews/`;
  }

  const query = movie.releaseYear
    ? `${movie.title} ${movie.releaseYear}`
    : movie.title;

  if (source === "imdb") {
    await page.goto(
      `https://www.imdb.com/find/?q=${encodeURIComponent(query)}&s=tt&ttype=ft`,
      { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }
    );
    await dismissConsentIfPresent(page);
    const candidates = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href*="/title/tt"]')).map((a) => ({
        url: a.href,
        title: a.textContent?.trim() || null,
        description: a.closest("li")?.textContent?.trim() || null,
      }))
    );
    return pickBestSourceUrl("imdb", candidates, movie);
  }

  if (source === "rotten_tomatoes") {
    await page.goto(
      `https://www.rottentomatoes.com/search?search=${encodeURIComponent(movie.title)}`,
      { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }
    );
    await dismissConsentIfPresent(page);
    await page.waitForTimeout(1500);
    const candidates = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("search-page-media-row"));
      if (rows.length > 0) {
        return rows.flatMap((row) => {
          const link = row.querySelector('a[href*="/m/"]');
          if (!link) return [];
          const year = row.getAttribute("releaseyear") || "";
          return [
            {
              url: link.href,
              title: `${link.textContent?.trim() || ""} ${year}`.trim(),
              description: row.textContent?.trim() || null,
            },
          ];
        });
      }
      return Array.from(document.querySelectorAll('a[href*="/m/"]')).map((a) => ({
        url: a.href,
        title: a.textContent?.trim() || null,
        description: a.parentElement?.textContent?.trim() || null,
      }));
    });
    return pickBestSourceUrl("rotten_tomatoes", candidates, movie);
  }

  if (source === "metacritic") {
    await page.goto(
      `https://www.metacritic.com/search/${encodeURIComponent(movie.title)}/?category=2`,
      { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }
    );
    await dismissConsentIfPresent(page);
    await page.waitForTimeout(1500);
    const candidates = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href*="/movie/"]')).map((a) => ({
        url: a.href,
        title: a.textContent?.trim() || null,
        description: a.closest("div")?.textContent?.trim() || null,
      }))
    );
    return pickBestSourceUrl("metacritic", candidates, movie);
  }

  if (source === "letterboxd") {
    await page.goto(
      `https://letterboxd.com/search/films/${encodeURIComponent(movie.title)}/`,
      { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }
    );
    await dismissConsentIfPresent(page);
    await page.waitForTimeout(1200);
    const candidates = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href*="/film/"]')).map((a) => ({
        url: a.href,
        title: a.textContent?.trim() || null,
        description: a.closest("li")?.textContent?.trim() || null,
      }))
    );
    return pickBestSourceUrl("letterboxd", candidates, movie);
  }

  return null;
}

async function scrapeImdb(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
  await dismissConsentIfPresent(page);
  await page.waitForTimeout(1500);

  for (let i = 0; i < MAX_LOAD_MORE_CLICKS; i += 1) {
    const moreBtn = page
      .locator(
        'button:has-text("25 more"), button:has-text("All"), button.ipc-see-more__button, #load-more-trigger'
      )
      .first();
    const visible = await moreBtn.isVisible({ timeout: 1500 }).catch(() => false);
    if (!visible) break;
    await moreBtn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }

  // Expand spoiler/truncated review bodies where possible
  const spoilerButtons = page.locator('button:has-text("Spoiler")');
  const spoilerCount = Math.min(await spoilerButtons.count().catch(() => 0), 20);
  for (let i = 0; i < spoilerCount; i += 1) {
    await spoilerButtons.nth(i).click({ timeout: 1000 }).catch(() => {});
  }

  return page.evaluate((fallbackUrl) => {
    const cards = Array.from(
      document.querySelectorAll(
        'article.user-review-item, [data-testid="review-card-parent"], .review-container'
      )
    );
    return cards.map((card) => {
      const title =
        card
          .querySelector(
            '[data-testid="review-summary"], .ipc-title__text, a.title'
          )
          ?.textContent?.trim() || null;
      const content =
        card
          .querySelector(
            '[data-testid="review-overflow"], .ipc-html-content-inner-div, .text.show-more__control'
          )
          ?.textContent?.trim() || "";
      const ratingRaw =
        card
          .querySelector(
            '.ipc-rating-star--rating, .rating-other-user-rating span'
          )
          ?.textContent?.trim() || null;
      const rating = ratingRaw
        ? ratingRaw.includes("/")
          ? ratingRaw
          : `${ratingRaw}/10`
        : null;
      const author =
        card
          .querySelector('[data-testid="author-link"], .display-name-link a')
          ?.textContent?.trim() || null;
      const publishedAt =
        card
          .querySelector('.review-date, li.review-date, [data-testid="review-date"]')
          ?.textContent?.trim() || null;
      const permalink = card.querySelector('a[href*="/review/"]')?.href || fallbackUrl;
      return { author, title, rating, content, publishedAt, sourceUrl: permalink };
    });
  }, url);
}

async function scrapeRottenTomatoes(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
  await dismissConsentIfPresent(page);
  await page.waitForTimeout(1500);

  for (let i = 0; i < MAX_LOAD_MORE_CLICKS; i += 1) {
    const nextBtn = page
      .locator(
        'rt-button[data-qa="load-more-btn"], button[data-qa="load-more-btn"], button:has-text("Load More"), rt-button:has-text("Load More"), rt-button[data-qa="next-btn"], button[data-qa="next-btn"]'
      )
      .first();
    const visible = await nextBtn.isVisible({ timeout: 1500 }).catch(() => false);
    if (!visible) break;
    const disabled = await nextBtn.isDisabled().catch(() => false);
    if (disabled) break;
    await nextBtn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }

  return page.evaluate((fallbackUrl) => {
    const cards = Array.from(
      document.querySelectorAll(
        '.review-row, [data-qa="review-item"], review-speech-balloon, .audience-review-row'
      )
    );
    return cards.map((card) => {
      const content =
        card
          .querySelector(
            '.review-text, [data-qa="review-quote"], [data-qa="review-text"], p[slot="reviewQuote"]'
          )
          ?.textContent?.trim() || "";
      const author =
        card
          .querySelector(
            '.display-name, [data-qa="review-critic-link"], [data-qa="review-name"], a[data-qa="review-critic-link"]'
          )
          ?.textContent?.trim() || null;
      const publication =
        card
          .querySelector('.publication, [data-qa="review-critic-publication"]')
          ?.textContent?.trim() || null;
      const scoreIcon = card.querySelector("score-icon-critics, score-icon-critic-deprecated");
      const sentiment = scoreIcon?.getAttribute("sentiment") || null;
      const scoreText =
        card
          .querySelector('.original-score-and-url, [data-qa="review-score"]')
          ?.textContent?.trim() || null;
      const rating = scoreText || (sentiment ? sentiment.toUpperCase() : null);
      const publishedAt =
        card
          .querySelector('[data-qa="review-date"], .review-date')
          ?.textContent?.trim() || null;
      const permalink =
        card.querySelector('a[data-qa="review-link"]')?.href || fallbackUrl;
      return {
        author,
        title: publication,
        rating,
        content,
        publishedAt,
        sourceUrl: permalink,
      };
    });
  }, url);
}

async function scrapeMetacritic(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
  await dismissConsentIfPresent(page);
  await page.waitForTimeout(1500);

  for (let i = 0; i < MAX_LOAD_MORE_CLICKS; i += 1) {
    const beforeCount = await page
      .locator('.c-siteReview, [data-testid="product-review"]')
      .count()
      .catch(() => 0);

    const moreBtn = page
      .locator('button:has-text("Load More"), button:has-text("Show More")')
      .first();
    if (await moreBtn.isVisible({ timeout: 1200 }).catch(() => false)) {
      await moreBtn.click({ timeout: 5000 }).catch(() => {});
    } else {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    }
    await page.waitForTimeout(1500);

    const afterCount = await page
      .locator('.c-siteReview, [data-testid="product-review"]')
      .count()
      .catch(() => 0);
    if (afterCount <= beforeCount) break;
  }

  return page.evaluate((fallbackUrl) => {
    const cards = Array.from(
      document.querySelectorAll('.c-siteReview, [data-testid="product-review"]')
    );
    return cards.map((card) => {
      const content =
        card
          .querySelector('.c-siteReview_quote, [data-testid="review-quote"]')
          ?.textContent?.trim() || "";
      const author =
        card
          .querySelector('.c-siteReviewHeader_username, a[href*="/user/"]')
          ?.textContent?.trim() || null;
      const ratingRaw =
        card
          .querySelector('.c-siteReviewScore span, .c-siteReviewHeader_reviewScore')
          ?.textContent?.trim() || null;
      const rating = ratingRaw
        ? ratingRaw.includes("/")
          ? ratingRaw
          : `${ratingRaw}/10`
        : null;
      const publishedAt =
        card
          .querySelector('.c-siteReviewHeader_reviewDate')
          ?.textContent?.trim() || null;
      return {
        author,
        title: null,
        rating,
        content,
        publishedAt,
        sourceUrl: fallbackUrl,
      };
    });
  }, url);
}

async function scrapeLetterboxd(page, url) {
  const all = [];
  let currentUrl = url;

  for (let pageIndex = 0; pageIndex < MAX_LOAD_MORE_CLICKS; pageIndex += 1) {
    await page.goto(currentUrl, {
      waitUntil: "domcontentloaded",
      timeout: NAV_TIMEOUT_MS,
    });
    if (pageIndex === 0) {
      await dismissConsentIfPresent(page);
    }
    await page.waitForTimeout(1200);

    const pageReviews = await page.evaluate((fallbackUrl) => {
      const cards = Array.from(
        document.querySelectorAll(
          'article.production-viewing, li.film-detail, .film-detail-content'
        )
      );
      return cards.map((card) => {
        const content =
          card
            .querySelector('.body-text, .js-review-body, .review-body')
            ?.textContent?.trim() || "";
        const author =
          card
            .querySelector('.name, strong.displayname, a.avatar')
            ?.textContent?.trim() || null;
        const rating =
          card.querySelector('.rating, span[class*="rated-"]')?.textContent?.trim() ||
          null;
        const publishedAt =
          card.querySelector('time, .date, ._nobr')?.textContent?.trim() || null;
        const permalink =
          card.querySelector('a[href*="/film/"][href*="/"]')?.href || fallbackUrl;
        return {
          author,
          title: null,
          rating,
          content,
          publishedAt,
          sourceUrl: permalink,
        };
      });
    }, currentUrl);

    all.push(...pageReviews);
    if (all.length >= MAX_REVIEWS_PER_SOURCE) break;

    const nextHref = await page
      .locator('a.next, .paginate-nextprev a.next')
      .first()
      .getAttribute("href")
      .catch(() => null);
    if (!nextHref) break;
    currentUrl = new URL(nextHref, currentUrl).toString();
  }

  return all;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const scrapeRunId = Number(args["scrape-run-id"]);
  const movieId = Number(args["movie-id"]);
  const source = args.source;

  if (!Number.isInteger(scrapeRunId) || scrapeRunId <= 0) {
    throw new Error("Invalid --scrape-run-id");
  }
  if (!Number.isInteger(movieId) || movieId <= 0) {
    throw new Error("Invalid --movie-id");
  }
  if (!SCRAPE_SOURCES.includes(source)) {
    throw new Error(`Invalid --source: ${source}`);
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  let discoveredUrl = null;
  let browser = null;

  try {
    const movieRes = await pool.query(
      `SELECT "id", "title", "releaseYear", "imdbId" FROM "public"."Movie" WHERE "id" = $1 LIMIT 1`,
      [movieId]
    );
    const movie = movieRes.rows[0];
    if (!movie) {
      throw new Error(`Movie ${movieId} not found`);
    }

    await updateSourceStatus(pool, scrapeRunId, source, {
      status: "scraping",
      url: null,
      count: 0,
      error: null,
    });

    browser = await chromium.launch({
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
      viewport: { width: 1366, height: 900 },
      locale: "en-US",
    });
    const page = await context.newPage();
    await page.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "image" || type === "media" || type === "font") {
        return route.abort();
      }
      return route.continue();
    });

    discoveredUrl = await discoverSourceUrl(page, source, movie);
    if (!discoveredUrl) {
      await updateSourceStatus(pool, scrapeRunId, source, {
        status: "failed",
        url: null,
        count: 0,
        error: `No ${source} review page found for "${movie.title}".`,
      });
      return;
    }

    await updateSourceStatus(pool, scrapeRunId, source, {
      status: "scraping",
      url: discoveredUrl,
      count: 0,
      error: null,
    });

    let rawReviews = [];
    if (source === "imdb") {
      rawReviews = await scrapeImdb(page, discoveredUrl);
    } else if (source === "rotten_tomatoes") {
      rawReviews = await scrapeRottenTomatoes(page, discoveredUrl);
    } else if (source === "metacritic") {
      rawReviews = await scrapeMetacritic(page, discoveredUrl);
    } else if (source === "letterboxd") {
      rawReviews = await scrapeLetterboxd(page, discoveredUrl);
    }

    const reviews = dedupeReviews(rawReviews, MAX_REVIEWS_PER_SOURCE);

    if (reviews.length > 0) {
      await upsertSourceReviews(pool, {
        movieId,
        scrapeRunId,
        source,
        fallbackUrl: discoveredUrl,
        reviews,
      });
    }

    await updateSourceStatus(pool, scrapeRunId, source, {
      status: reviews.length > 0 ? "completed" : "failed",
      url: discoveredUrl,
      count: reviews.length,
      error:
        reviews.length === 0
          ? `No reviews extracted from ${source} (page may have blocked headless access or have no reviews).`
          : null,
    });

    console.log(
      JSON.stringify({
        scrapeRunId,
        movieId,
        source,
        url: discoveredUrl,
        count: reviews.length,
      })
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[scrape-source:${source}] failed:`, message);
    await updateSourceStatus(pool, scrapeRunId, source, {
      status: "failed",
      url: discoveredUrl,
      count: 0,
      error: message.slice(0, 400),
    }).catch(() => {});
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await pool.end().catch(() => {});
  }
}

void main();
