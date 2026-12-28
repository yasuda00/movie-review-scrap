import NextLink from "next/link";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { ThemeToggle } from "@/components/theme-toggle";

export default function SignUpPage() {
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
      <SignUpForm />
    </div>
  );
}
