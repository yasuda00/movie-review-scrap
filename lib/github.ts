export class GitHubConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubConfigError";
  }
}

export class GitHubApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

interface GitHubWorkflowConfig {
  token: string;
  owner: string;
  repo: string;
  workflowId: string;
  ref: string;
}

export function getGitHubWorkflowConfig(): GitHubWorkflowConfig {
  const token = process.env.GITHUB_TOKEN?.trim();
  const repoSlug = process.env.GITHUB_REPO?.trim();
  const workflowId =
    process.env.GITHUB_WORKFLOW_ID?.trim() || "scrape-reviews.yml";
  const ref = process.env.GITHUB_WORKFLOW_REF?.trim() || "main";

  if (!token) {
    throw new GitHubConfigError(
      "GITHUB_TOKEN is not configured. Add a fine-grained PAT with Actions: Read and write permission."
    );
  }

  if (!repoSlug || !/^[^/\s]+\/[^/\s]+$/.test(repoSlug)) {
    throw new GitHubConfigError(
      "GITHUB_REPO is not configured in owner/repo format."
    );
  }

  const [owner, repo] = repoSlug.split("/");
  return { token, owner, repo, workflowId, ref };
}

export async function dispatchScrapeWorkflow(params: {
  scrapeRunId: number;
  movieId: number;
}): Promise<void> {
  const { token, owner, repo, workflowId, ref } = getGitHubWorkflowConfig();
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref,
        inputs: {
          scrape_run_id: String(params.scrapeRunId),
          movie_id: String(params.movieId),
        },
      }),
      cache: "no-store",
    });
  } catch (err) {
    console.error(
      "[github:dispatch]",
      JSON.stringify({
        stage: "network",
        repo: `${owner}/${repo}`,
        workflowId,
        ref,
        scrapeRunId: params.scrapeRunId,
        movieId: params.movieId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    throw err;
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    const detail = bodyText.trim().slice(0, 240);
    console.error(
      "[github:dispatch]",
      JSON.stringify({
        stage: "http_error",
        repo: `${owner}/${repo}`,
        workflowId,
        ref,
        scrapeRunId: params.scrapeRunId,
        movieId: params.movieId,
        status: response.status,
      })
    );
    throw new GitHubApiError(
      detail
        ? `GitHub workflow_dispatch failed (${response.status}): ${detail}`
        : `GitHub workflow_dispatch failed with HTTP ${response.status}.`,
      response.status
    );
  }
}
