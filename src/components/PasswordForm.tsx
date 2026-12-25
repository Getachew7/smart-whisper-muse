import { FormEvent, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import * as api from "@/lib/api/mindvault";

/** Change your own password. `oneTime`: the current one came from an admin. */
export function PasswordForm({ oneTime = false, onDone }: { oneTime?: boolean; onDone: (user: api.Account) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) {
      setError("The two new passwords are different.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await api.changePassword(current, next));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="password-current">{oneTime ? "One-time password" : "Current password"}</Label>
        <Input id="password-current" type="password" autoComplete="current-password" required autoFocus
          value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password-new">New password</Label>
        <Input id="password-new" type="password" autoComplete="new-password" required minLength={10}
          aria-describedby="password-help" value={next} onChange={(e) => setNext(e.target.value)} />
        <p id="password-help" className="text-xs text-muted-foreground">At least 10 characters.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password-again">New password again</Label>
        <Input id="password-again" type="password" autoComplete="new-password" required
          value={again} onChange={(e) => setAgain(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        Save password
      </Button>
    </form>
  );
}
