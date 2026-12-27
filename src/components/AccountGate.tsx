import { createContext, FormEvent, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordForm } from "@/components/PasswordForm";
import * as api from "@/lib/api/mindvault";
import { BACK_EVENT, UNREACHABLE } from "@/lib/connection";

type State =
  | { step: "loading" }
  | { step: "unreachable"; reason: string }
  | { step: "setup" }
  | { step: "sign-in" }
  | { step: "new-password" }
  | { step: "in"; user: api.Account };

const AccountContext = createContext<{ user: api.Account; signOut: () => Promise<void> } | null>(null);

export function useAccount() {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used inside AccountGate");
  return ctx;
}

/** For pages only an admin can use. The backend checks this too. */
export function AdminOnly({ children }: { children: ReactNode }) {
  if (useAccount().user.role === "admin") return <>{children}</>;
  return (
    <div className="mx-auto max-w-3xl px-8 py-10">
      <h1 className="text-xl font-semibold">Only an admin can open this page</h1>
      <p className="mt-2 text-sm text-muted-foreground">Ask an admin if something here needs changing.</p>
    </div>
  );
}

const enter = (user: api.Account): State =>
  user.must_change_password ? { step: "new-password" } : { step: "in", user };

/**
 * Shows the app only to someone who is signed in. This is for convenience, not protection:
 * the backend refuses every request without a sign-in. Everything the app has loaded lives
 * below this component, so signing out also clears it from memory.
 */
export function AccountGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ step: "loading" });
  const queryClient = useQueryClient();

  const check = useCallback(async () => {
    setState({ step: "loading" });
    try {
      const me = await api.getMe();
      setState(me.user ? enter(me.user) : { step: me.needsSetup ? "setup" : "sign-in" });
    } catch (e) {
      setState({ step: "unreachable", reason: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  // The server is back: go on without a click. Only from the "can't reach" page.
  useEffect(() => {
    if (state.step !== "unreachable") return;
    const again = () => void check();
    window.addEventListener(BACK_EVENT, again);
    return () => window.removeEventListener(BACK_EVENT, again);
  }, [state.step, check]);

  // The backend said "not signed in" to some request: the session ran out, or ended elsewhere.
  useEffect(() => {
    const onSignedOut = () => {
      queryClient.clear();
      setState((s) => (s.step === "in" || s.step === "new-password" ? { step: "sign-in" } : s));
    };
    window.addEventListener(api.SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(api.SIGNED_OUT_EVENT, onSignedOut);
  }, [queryClient]);

  const signOut = useCallback(async () => {
    await api.signOut();
    queryClient.clear();
    setState({ step: "sign-in" });
  }, [queryClient]);

  if (state.step === "in") {
    return (
      <AccountContext.Provider value={{ user: state.user, signOut }}>{children}</AccountContext.Provider>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
            <Sparkles className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="text-sm font-semibold tracking-tight">MINDVAULT</span>
        </div>
        {state.step === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Opening MindVault…
          </p>
        )}
        {state.step === "unreachable" && (
          <>
            <h1 className="text-xl font-semibold">MindVault didn't open</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {state.reason === UNREACHABLE
                ? "The MindVault server can't be reached. This does not change your documents. This page opens by itself when it is back. If it takes long, tell the person who runs MindVault."
                : state.reason}
            </p>
            <Button className="mt-5" onClick={() => void check()}>
              Try again
            </Button>
          </>
        )}
        {(state.step === "setup" || state.step === "sign-in") && (
          <AccountForm
            key={state.step}
            first={state.step === "setup"}
            onDone={(user) => setState(enter(user))}
          />
        )}
        {state.step === "new-password" && (
          <>
            <h1 className="text-xl font-semibold">Choose your own password</h1>
            <p className="mb-5 mt-2 text-sm text-muted-foreground">
              The one from your admin works only until you do this.
            </p>
            <PasswordForm oneTime onDone={(user) => setState(enter(user))} />
            <Button variant="ghost" className="mt-2 w-full" onClick={() => void signOut()}>
              Sign out
            </Button>
          </>
        )}
      </div>
    </main>
  );
}

function AccountForm({ first, onDone }: { first: boolean; onDone: (user: api.Account) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await (first ? api.createFirstAccount({ name, email, password }) : api.signIn(email, password)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <h1 className="text-xl font-semibold">{first ? "Create your account" : "Sign in"}</h1>
      {first && (
        <p className="mt-2 text-sm text-muted-foreground">
          This first account is the admin. It keeps every workspace, document and conversation
          already in MindVault.
        </p>
      )}
      <div className="mt-5 space-y-4">
        {first && (
          <div className="space-y-1.5">
            <Label htmlFor="account-name">Name</Label>
            <Input id="account-name" autoComplete="name" required autoFocus value={name}
              onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="account-email">Email</Label>
          <Input id="account-email" type="email" autoComplete="username" required autoFocus={!first}
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="account-password">Password</Label>
          <Input id="account-password" type="password" required minLength={first ? 10 : undefined}
            autoComplete={first ? "new-password" : "current-password"}
            aria-describedby={first ? "account-password-help" : undefined}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          {first && (
            <p id="account-password-help" className="text-xs text-muted-foreground">
              At least 10 characters.
            </p>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="mt-5 w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {first ? "Create account" : "Sign in"}
      </Button>
    </form>
  );
}
