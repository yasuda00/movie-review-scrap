import NextLink from "next/link";
import { SignUpForm } from "@/components/auth/sign-up-form";

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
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
