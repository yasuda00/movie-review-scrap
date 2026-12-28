"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Spinner, toast } from "@heroui/react";
import { authClient } from "@/lib/auth/client";
import { getAuthErrorMessage } from "@/lib/auth/schemas";

export function SignOutButton() {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  async function handleSignOut() {
    setIsPending(true);
    try {
      const result = await authClient.signOut();
      if (result?.error) {
        toast.danger("Sign out failed", {
          description: getAuthErrorMessage(result.error, "Unable to sign out."),
        });
        return;
      }
      router.replace("/auth/sign-in");
      router.refresh();
    } catch (err) {
      toast.danger("Sign out failed", {
        description: getAuthErrorMessage(err, "Unable to sign out."),
      });
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Button
      isPending={isPending}
      size="sm"
      variant="outline"
      onPress={handleSignOut}
    >
      {({ isPending: pending }) => (
        <>
          {pending ? <Spinner color="current" size="sm" /> : null}
          {pending ? "Signing out..." : "Sign out"}
        </>
      )}
    </Button>
  );
}
