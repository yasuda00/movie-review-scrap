"use client";

import { useState, type FormEvent } from "react";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  Button,
  Card,
  FieldError,
  Form,
  Input,
  Label,
  Separator,
  Spinner,
  TextField,
} from "@heroui/react";
import { authClient } from "@/lib/auth/client";
import { getAuthErrorMessage, signInSchema, toFieldErrors } from "@/lib/auth/schemas";

function getSafeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/dashboard";
  }
  return raw;
}

export function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const clearFieldError = (field: string) => {
    setValidationErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const formData = new FormData(e.currentTarget);
    const parsed = signInSchema.safeParse({
      email: String(formData.get("email") ?? "").trim(),
      password: String(formData.get("password") ?? ""),
    });

    if (!parsed.success) {
      setValidationErrors(toFieldErrors(parsed.error));
      return;
    }

    setValidationErrors({});
    setIsPending(true);

    try {
      const result = await authClient.signIn.email({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (result?.error) {
        setFormError(
          getAuthErrorMessage(result.error, "Invalid email or password.")
        );
        return;
      }

      const target = getSafeRedirect(searchParams.get("redirectTo"));
      router.replace(target);
      router.refresh();
    } catch (err) {
      setFormError(getAuthErrorMessage(err, "Invalid email or password."));
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Card className="w-full max-w-md shadow-sm">
      <Card.Header className="flex flex-col gap-1 pb-2">
        <Card.Title className="text-2xl font-semibold tracking-tight">
          Sign in
        </Card.Title>
        <Card.Description>
          Enter your email and password to access your dashboard.
        </Card.Description>
      </Card.Header>

      <Card.Content className="flex flex-col gap-4 pt-2">
        {formError ? (
          <Alert status="danger" role="alert">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Sign in failed</Alert.Title>
              <Alert.Description>{formError}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}

        <Form
          className="flex flex-col gap-4"
          validationBehavior="aria"
          validationErrors={validationErrors}
          onSubmit={handleSubmit}
        >
          <TextField
            fullWidth
            isRequired
            name="email"
            type="email"
            onChange={() => clearFieldError("email")}
          >
            <Label>Email</Label>
            <Input
              autoComplete="email"
              placeholder="you@example.com"
              variant="secondary"
            />
            <FieldError />
          </TextField>

          <TextField
            fullWidth
            isRequired
            name="password"
            type="password"
            onChange={() => clearFieldError("password")}
          >
            <Label>Password</Label>
            <Input
              autoComplete="current-password"
              placeholder="Enter your password"
              variant="secondary"
            />
            <FieldError />
          </TextField>

          <Button
            className="mt-1"
            fullWidth
            isPending={isPending}
            type="submit"
            variant="primary"
          >
            {({ isPending: pending }) => (
              <>
                {pending ? <Spinner color="current" size="sm" /> : null}
                {pending ? "Signing in..." : "Sign in"}
              </>
            )}
          </Button>
        </Form>
      </Card.Content>

      <Separator className="my-2" />

      <Card.Footer className="flex items-center justify-center gap-1.5 pt-2 text-sm text-muted">
        <span>Don&apos;t have an account?</span>
        <NextLink
          className="font-medium text-accent underline-offset-4 hover:underline"
          href="/auth/sign-up"
        >
          Sign up
        </NextLink>
      </Card.Footer>
    </Card>
  );
}
