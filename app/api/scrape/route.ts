import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { scrapeRequestSchema } from "@/lib/firecrawl";
import { inngest, movieReviewScrapeRequested } from "@/lib/inngest/client";

export async function POST(request: Request) {
  const { data } = await auth.getSession();
  const user = data?.user;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = scrapeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const { ids } = await inngest.send(
    movieReviewScrapeRequested.create({
      url: parsed.data.url,
      requestedBy: user.id,
    })
  );

  return NextResponse.json(
    {
      ok: true,
      eventIds: ids,
      url: parsed.data.url,
    },
    { status: 202 }
  );
}
