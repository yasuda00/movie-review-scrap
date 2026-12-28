import NextLink from "next/link";
import { Card, Chip, Separator } from "@heroui/react";
import { ThemeToggle } from "@/components/theme-toggle";

export default function Home() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-16">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-lg shadow-sm">
        <Card.Header className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Chip color="accent" size="sm" variant="soft">
              Neon Auth
            </Chip>
            <Chip size="sm" variant="soft">
              HeroUI v3
            </Chip>
          </div>
          <Card.Title className="text-3xl font-semibold tracking-tight">
            Movie Review Scrap
          </Card.Title>
          <Card.Description>
            Sign in or create an account to open your protected dashboard.
          </Card.Description>
        </Card.Header>

        <Separator className="my-2" />

        <Card.Footer className="flex flex-wrap gap-3 pt-2">
          <NextLink
            className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90"
            href="/auth/sign-in"
          >
            Sign in
          </NextLink>
          <NextLink
            className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-surface px-5 text-sm font-medium text-foreground transition-colors hover:bg-default"
            href="/auth/sign-up"
          >
            Create account
          </NextLink>
          <NextLink
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-muted transition-colors hover:text-foreground"
            href="/dashboard"
          >
            Dashboard
          </NextLink>
        </Card.Footer>
      </Card>
    </div>
  );
}
