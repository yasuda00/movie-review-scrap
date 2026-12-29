import "dotenv/config";
import pg from "pg";
import { REVIEW_SOURCES } from "../lib/reviews.ts";
import { computeFinalRunState, parseCliArgs } from "./scrape-utils.mjs";

const { Pool } = pg;

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const scrapeRunId = Number(args["scrape-run-id"]);

  if (!Number.isInteger(scrapeRunId) || scrapeRunId <= 0) {
    throw new Error("Invalid --scrape-run-id");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const res = await pool.query(
      `SELECT "id", "sourceStatuses" FROM "public"."ScrapeRun" WHERE "id" = $1 LIMIT 1`,
      [scrapeRunId]
    );
    const run = res.rows[0];
    if (!run) {
      throw new Error(`ScrapeRun ${scrapeRunId} not found`);
    }

    const { status, error, sourceStatuses, succeededSources } =
      computeFinalRunState(run.sourceStatuses, REVIEW_SOURCES);

    await pool.query(
      `
      UPDATE "public"."ScrapeRun"
      SET
        "status" = $2,
        "sourceStatuses" = $3::json,
        "error" = $4,
        "updatedAt" = NOW()
      WHERE "id" = $1
      `,
      [scrapeRunId, status, JSON.stringify(sourceStatuses), error]
    );

    console.log(
      JSON.stringify({
        scrapeRunId,
        status,
        succeededSources,
      })
    );
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[finalize-scrape] failed:", err);
  process.exit(1);
});
