"use client";

import { useState, type FormEvent } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import {
  Alert,
  Button,
  Card,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  Separator,
  Spinner,
  TextField,
} from "@heroui/react";
import { authClient } from "@/lib/auth/client";
import { getAuthErrorMessage, signUpSchema, toFieldErrors } from "@/lib/auth/schemas";

export function SignUpForm() {
  const router = useRouter();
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
    const parsed = signUpSchema.safeParse({
      name: String(formData.get("name") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim(),
      password: String(formData.get("password") ?? ""),
      confirmPassword: String(formData.get("confirmPassword") ?? ""),
    });

    if (!parsed.success) {
      setValidationErrors(toFieldErrors(parsed.error));
      return;
    }

    setValidationErrors({});
    setIsPending(true);

    try {
      const result = await authClient.signUp.email({
        name: parsed.data.name,
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (result?.error) {
        setFormError(
          getAuthErrorMessage(result.error, "Unable to create your account.")
        );
        return;
      }

      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setFormError(
        getAuthErrorMessage(err, "Unable to create your account.")
      );
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Card className="w-full max-w-md shadow-sm">
      <Card.Header className="flex flex-col gap-1 pb-2">
        <Card.Title className="text-2xl font-semibold tracking-tight">
          Create an account
        </Card.Title>
        <Card.Description>
          Sign up to start tracking and analyzing movie reviews.
        </Card.Description>
      </Card.Header>

      <Card.Content className="flex flex-col gap-4 pt-2">
        {formError ? (
          <Alert status="danger" role="alert">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Sign up failed</Alert.Title>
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
            name="name"
            type="text"
            onChange={() => clearFieldError("name")}
          >
            <Label>Name</Label>
            <Input
              autoComplete="name"
              placeholder="Jane Doe"
              variant="secondary"
            />
            <FieldError />
          </TextField>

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
            onChange={() => {
              clearFieldError("password");
              clearFieldError("confirmPassword");
            }}
          >
            <Label>Password</Label>
            <Input
              autoComplete="new-password"
              placeholder="Create a password"
              variant="secondary"
            />
            <Description>At least 8 characters.</Description>
            <FieldError />
          </TextField>

          <TextField
            fullWidth
            isRequired
            name="confirmPassword"
            type="password"
            onChange={() => clearFieldError("confirmPassword")}
          >
            <Label>Confirm password</Label>
            <Input
              autoComplete="new-password"
              placeholder="Re-enter your password"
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
                {pending ? "Creating account..." : "Create account"}
              </>
            )}
          </Button>
        </Form>
      </Card.Content>

      <Separator className="my-2" />

      <Card.Footer className="flex items-center justify-center gap-1.5 pt-2 text-sm text-muted">
        <span>Already have an account?</span>
        <NextLink
          className="font-medium text-accent underline-offset-4 hover:underline"
          href="/auth/sign-in"
        >
          Sign in
        </NextLink>
      </Card.Footer>
    </Card>
  );
}
