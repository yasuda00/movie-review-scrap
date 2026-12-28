import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import {
  TmdbApiError,
  TmdbConfigError,
  isTmdbConfigured,
  searchTmdbMovies,
} from "@/lib/tmdb";

export async function GET(request: Request) {
  const { data } = await auth.getSession();
  if (!data?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim() ?? "";

  if (!isTmdbConfigured()) {
    return NextResponse.json(
      {
        error:
          "TMDB credentials are not configured. Add TMDB_READ_ACCESS_TOKEN (or TMDB_API_KEY) to your .env file.",
        code: "TMDB_NOT_CONFIGURED",
        movies: [],
      },
      { status: 503 }
    );
  }

  if (query.length < 2) {
    return NextResponse.json({ movies: [] });
  }

  try {
    const movies = await searchTmdbMovies(query);
    return NextResponse.json({ movies });
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { error: err.message, code: "TMDB_NOT_CONFIGURED", movies: [] },
        { status: 503 }
      );
    }
    if (err instanceof TmdbApiError) {
      return NextResponse.json(
        { error: err.message, movies: [] },
        { status: err.status === 401 ? 502 : 500 }
      );
    }
    return NextResponse.json(
      { error: "Failed to search movies on TMDB.", movies: [] },
      { status: 500 }
    );
  }
}
