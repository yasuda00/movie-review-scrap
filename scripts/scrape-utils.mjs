export function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = "true";
    }
  }
  return args;
}

export function dedupeReviews(items, maxReviews = 200) {
  const seen = new Set();
  const cleaned = [];

  for (const item of items) {
    const content = String(item?.content ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (content.length < 15) continue;

    const key = content.slice(0, 140).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    cleaned.push({
      author: item?.author ? String(item.author).trim() || null : null,
      title: item?.title ? String(item.title).trim() || null : null,
      rating: item?.rating ? String(item.rating).trim() || null : null,
      content,
      publishedAt: item?.publishedAt
        ? String(item.publishedAt).trim() || null
        : null,
      sourceUrl: item?.sourceUrl ? String(item.sourceUrl).trim() || null : null,
    });

    if (cleaned.length >= maxReviews) break;
  }

  return cleaned;
}

export function computeFinalRunState(sourceStatusesInput, expectedSources) {
  const sourceStatuses = { ...(sourceStatusesInput ?? {}) };
  let succeededSources = 0;

  for (const source of expectedSources) {
    const current = sourceStatuses[source];
    if (!current || current.status === "pending" || current.status === "scraping") {
      sourceStatuses[source] = {
        status: "failed",
        url: current?.url ?? null,
        count: current?.count ?? 0,
        error: current?.error ?? "Scraper job did not complete.",
      };
    } else if (current.status === "completed") {
      succeededSources += 1;
    }
  }

  const status = succeededSources > 0 ? "completed" : "failed";
  const error =
    succeededSources === 0
      ? "Could not extract reviews from any review source."
      : null;

  return { status, error, sourceStatuses, succeededSources };
}
