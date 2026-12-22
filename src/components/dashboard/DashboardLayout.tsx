"use client";

import { useCallback, useEffect, useReducer, useRef, type ReactNode } from "react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useMutation,
  useQuery,
} from "convex/react";
import { api } from "@convex/_generated/api";
import { AppShell } from "@/components/dashboard/AppShell";
import { SignInCta } from "@/components/SignInCta";
import { ErrorState, FullScreenLoader } from "@/components/ui/States";
import { LoopMark } from "@/components/icons";
import { getErrorMessage } from "@/lib/errors";

export function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <FullScreenLoader label="Checking your session…" />
      </AuthLoading>
      <Unauthenticated>
        <SignedOutPanel />
      </Unauthenticated>
      <Authenticated>
        <ProfileGate>{children}</ProfileGate>
      </Authenticated>
    </>
  );
}

function SignedOutPanel() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <LoopMark className="h-11 w-11 text-brand" />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">You&apos;re signed out</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">
        Sign in to see your dashboard, manage listings and respond to borrow requests.
      </p>
      <div className="mt-6">
        <SignInCta>Sign in to continue</SignInCta>
      </div>
    </div>
  );
}

interface ProfileSyncState {
  error: string | null;
}

type ProfileSyncAction = { type: "start" } | { type: "done" } | { type: "error"; message: string };

function profileSyncReducer(_state: ProfileSyncState, action: ProfileSyncAction): ProfileSyncState {
  switch (action.type) {
    case "start":
      return { error: null };
    case "done":
      return { error: null };
    case "error":
      return { error: action.message };
  }
}

/**
 * Syncs the Convex profile with the verified Clerk identity on every dashboard
 * load (role, email and name are derived server-side in users.ensureUser).
 * Renders children only once a profile row exists, so every view can rely on
 * the caller's user document being present.
 */
function ProfileGate({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.current);
  const ensureUser = useMutation(api.users.ensureUser);
  const [sync, dispatch] = useReducer(profileSyncReducer, { error: null });
  const startedRef = useRef(false);

  const syncProfile = useCallback(() => {
    dispatch({ type: "start" });
    ensureUser({})
      .then(() => dispatch({ type: "done" }))
      .catch((error: unknown) => dispatch({ type: "error", message: getErrorMessage(error) }));
  }, [ensureUser]);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    syncProfile();
  }, [syncProfile]);

  if (me === null && sync.error) {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4">
        <ErrorState
          title="We couldn't prepare your profile"
          description={sync.error}
          onRetry={syncProfile}
        />
      </div>
    );
  }

  if (me === undefined || me === null) {
    return <FullScreenLoader label="Setting up your lending profile…" />;
  }

  return <AppShell me={me}>{children}</AppShell>;
}
