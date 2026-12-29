import { Suspense } from "react";
import NextLink from "next/link";
import { redirect } from "next/navigation";
import { Avatar, Chip, Skeleton } from "@heroui/react";
import { auth } from "@/lib/auth/server";
import { isTmdbConfigured } from "@/lib/tmdb";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { MovieReviewWorkspace } from "@/components/movies/movie-review-workspace";
import { ThemeToggle } from "@/components/theme-toggle";

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name?.trim() || email?.trim() || "U").toUpperCase();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`;
  }
  return source.slice(0, 2);
}

async function DashboardContent() {
  const { data } = await auth.getSession();
  const user = data?.user;
  const session = data?.session;

  if (!user || !session) {
    redirect("/auth/sign-in");
  }

  const displayName = user.name?.trim() || user.email;
  const initials = getInitials(user.name, user.email);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <NextLink
              className="text-base font-semibold tracking-tight text-foreground"
              href="/dashboard"
            >
              Movie Review Scrap
            </NextLink>
            <Chip color="accent" size="sm" variant="soft">
              Dashboard
            </Chip>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-foreground">{displayName}</p>
              <p className="text-xs text-muted">{user.email}</p>
            </div>
            <Avatar size="sm">
              {user.image ? (
                <Avatar.Image alt={displayName} src={user.image} />
              ) : null}
              <Avatar.Fallback>{initials}</Avatar.Fallback>
            </Avatar>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-8">
        <section className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Movie Review Scraper
          </h1>
          <p className="text-sm text-muted">
            Search any movie with TMDB and gather reviews from TMDB, IMDb, Rotten Tomatoes, Metacritic, and Letterboxd.
          </p>
        </section>

        <MovieReviewWorkspace tmdbConfigured={isTmdbConfigured()} />
      </main>
    </div>
  );
}

function DashboardFallback() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-6 py-8">
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
      </div>
      <Skeleton className="h-52 w-full rounded-xl" />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <DashboardContent />
    </Suspense>
  );
}
