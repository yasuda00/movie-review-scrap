import { Suspense } from "react";
import NextLink from "next/link";
import { Card, Skeleton } from "@heroui/react";
import { SignInForm } from "@/components/auth/sign-in-form";
import { ThemeToggle } from "@/components/theme-toggle";

function AuthCardFallback() {
  return (
    <Card className="w-full max-w-md shadow-sm">
      <Card.Content className="flex flex-col gap-4 py-6">
        <Skeleton className="h-7 w-28 rounded-md" />
        <Skeleton className="h-4 w-56 rounded-md" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </Card.Content>
    </Card>
  );
}

export default function SignInPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="mb-6 flex items-center gap-2">
        <NextLink
          className="text-lg font-semibold tracking-tight text-foreground"
          href="/"
        >
          Movie Review Scrap
        </NextLink>
      </div>
      <Suspense fallback={<AuthCardFallback />}>
        <SignInForm />
      </Suspense>
    </div>
  );
}
