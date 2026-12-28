import { Suspense } from "react";
import NextLink from "next/link";
import { redirect } from "next/navigation";
import { Avatar, Card, Chip, Separator, Skeleton, Surface } from "@heroui/react";
import { auth } from "@/lib/auth/server";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name?.trim() || email?.trim() || "U").toUpperCase();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`;
  }
  return source.slice(0, 2);
}

function formatDate(value?: string | Date | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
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
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-6 py-4">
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

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-8">
        <section className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome back, {displayName}
          </h1>
          <p className="text-sm text-muted">
            You are signed in with Neon Auth. Your session is active and protected.
          </p>
        </section>

        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <Card.Header>
              <Card.Title className="text-sm font-medium text-muted">
                Account Status
              </Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-row flex-wrap items-center gap-2">
              <Chip color="success" size="sm" variant="soft">
                Authenticated
              </Chip>
              <Chip
                color={user.emailVerified ? "success" : "warning"}
                size="sm"
                variant="soft"
              >
                {user.emailVerified ? "Email verified" : "Email unverified"}
              </Chip>
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title className="text-sm font-medium text-muted">
                Session Expires
              </Card.Title>
            </Card.Header>
            <Card.Content>
              <p className="text-base font-semibold text-foreground">
                {formatDate(session.expiresAt)}
              </p>
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title className="text-sm font-medium text-muted">
                Member Since
              </Card.Title>
            </Card.Header>
            <Card.Content>
              <p className="text-base font-semibold text-foreground">
                {formatDate(user.createdAt)}
              </p>
            </Card.Content>
          </Card>
        </div>

        <Card>
          <Card.Header>
            <Card.Title>Profile Details</Card.Title>
            <Card.Description>
              Identity synced from your Neon Auth session.
            </Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            <div className="flex items-center gap-4">
              <Avatar size="lg">
                {user.image ? (
                  <Avatar.Image alt={displayName} src={user.image} />
                ) : null}
                <Avatar.Fallback>{initials}</Avatar.Fallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-foreground">
                  {displayName}
                </p>
                <p className="truncate text-sm text-muted">{user.email}</p>
              </div>
            </div>

            <Separator />

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Surface className="rounded-xl p-3" variant="secondary">
                <dt className="text-xs font-medium text-muted">User ID</dt>
                <dd className="mt-1 truncate font-mono text-xs text-foreground">
                  {user.id}
                </dd>
              </Surface>
              <Surface className="rounded-xl p-3" variant="secondary">
                <dt className="text-xs font-medium text-muted">Session ID</dt>
                <dd className="mt-1 truncate font-mono text-xs text-foreground">
                  {session.id}
                </dd>
              </Surface>
            </dl>
          </Card.Content>
        </Card>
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
