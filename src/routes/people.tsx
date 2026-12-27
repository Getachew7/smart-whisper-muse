import { createFileRoute } from "@tanstack/react-router";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Check, Copy, Loader2, MoreHorizontal, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { AdminOnly, useAccount } from "@/components/AccountGate";
import { ShareWorkspace } from "@/components/ShareWorkspace";
import { useMindvault } from "@/context/MindvaultContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import * as api from "@/lib/api/mindvault";
import { useBackAgain } from "@/lib/connection";

export const Route = createFileRoute("/people")({
  head: () => ({ meta: [{ title: "People — MINDVAULT" }] }),
  component: () => (
    <AdminOnly>
      <PeoplePage />
    </AdminOnly>
  ),
});

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";

/** Loads a list, and again on demand. */
function useList<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await load());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [load]);
  const back = useBackAgain();
  useEffect(() => {
    void reload();
  }, [reload, back]);
  return { data, error, reload };
}

function Waiting({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="py-6 text-sm text-destructive">{error}</p>
  ) : (
    <Loader2 className="my-6 h-4 w-4 animate-spin text-muted-foreground" />
  );
}

function PeoplePage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-8 py-10">
        <h1 className="font-serif text-3xl font-medium tracking-tight">People</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Who can sign in, which workspaces they can open, and who changed what.
        </p>
        <Tabs defaultValue="accounts" className="mt-6">
          <TabsList>
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="workspaces">Workspaces</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
          </TabsList>
          <TabsContent value="accounts"><Accounts /></TabsContent>
          <TabsContent value="workspaces"><Workspaces /></TabsContent>
          <TabsContent value="activity"><Activity /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Accounts() {
  const { user } = useAccount();
  const { data, error, reload } = useList(api.listPeople);
  const [adding, setAdding] = useState(false);
  const [oneTime, setOneTime] = useState<{ name: string; email: string; password: string } | null>(null);

  const act = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (e) {
      toast.error(messageOf(e));
    }
    await reload();
  };

  if (!data) return <Waiting error={error} />;
  return (
    <>
      <div className="my-4 flex justify-end">
        <Button onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add a person</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead>
            <TableHead>Last sign-in</TableHead><TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                <div className="font-medium">{p.name}{p.id === user.id && " (you)"}</div>
                <div className="text-xs text-muted-foreground">{p.email}</div>
              </TableCell>
              <TableCell>{p.role === "admin" ? "Admin" : "Member"}</TableCell>
              <TableCell className={p.active ? "" : "text-muted-foreground"}>
                {!p.active ? "Switched off" : p.must_change_password ? "Has a one-time password" : "Active"}
              </TableCell>
              <TableCell>{when(p.last_sign_in)}</TableCell>
              <TableCell className="text-right">
                {p.id !== user.id && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${p.name}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {p.active && (
                        <>
                          <DropdownMenuItem onClick={() => void act(() =>
                            api.updatePerson(p.id, { role: p.role === "admin" ? "member" : "admin" }))}>
                            {p.role === "admin" ? "Make a member" : "Make an admin"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => void act(async () =>
                            setOneTime({ name: p.name, email: p.email, password: await api.resetPassword(p.id) }))}>
                            Reset password
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuItem onClick={() => void act(() => api.updatePerson(p.id, { active: !p.active }))}>
                        {p.active ? "Switch off account" : "Switch on account"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="mt-4 text-xs text-muted-foreground">
        Admins manage accounts, workspaces and Settings. Switching an account off signs the person
        out at once; their documents and conversations are kept.
      </p>
      <AddPerson open={adding} onClose={() => setAdding(false)}
        onAdded={(added) => { setAdding(false); setOneTime(added); void reload(); }} />
      <OneTimePassword value={oneTime} onClose={() => setOneTime(null)} />
    </>
  );
}

function AddPerson({ open, onClose, onAdded }: {
  open: boolean;
  onClose: () => void;
  onAdded: (added: { name: string; email: string; password: string }) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<api.Account["role"]>("member");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(""); setEmail(""); setRole("member"); setError(null);
    }
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.addPerson({ name, email, role });
      onAdded({ name: r.person.name, email: r.person.email, password: r.one_time_password });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a person</DialogTitle>
          <DialogDescription>
            They get a private workspace of their own. Add them to shared workspaces afterwards.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="person-name">Name</Label>
            <Input id="person-name" required autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="person-email">Email</Label>
            <Input id="person-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="person-role">Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as api.Account["role"])}>
              <SelectTrigger id="person-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Add person
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OneTimePassword({ value, onClose }: {
  value: { name: string; email: string; password: string } | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [value]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value!.password);
      setCopied(true);
    } catch {
      toast.error("Could not copy it. Select the password and copy it yourself.");
    }
  };
  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>One-time password for {value?.name}</DialogTitle>
          <DialogDescription>
            Give it to them yourself; MindVault doesn't send email. They sign in with {value?.email} and
            then choose their own. It is shown only now.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <code className="flex-1 select-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm">
            {value?.password}
          </code>
          <Button variant="outline" onClick={() => void copy()}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <Button onClick={onClose}>Done</Button>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function Workspaces() {
  const { refreshWorkspaces } = useMindvault();
  const { data, error, reload } = useList(api.listAllWorkspaces);
  const [sharing, setSharing] = useState<api.WorkspaceOverview | null>(null);
  const [deleting, setDeleting] = useState<api.WorkspaceOverview | null>(null);

  const remove = async (w: api.WorkspaceOverview) => {
    try {
      await api.deleteWorkspace(w.id);
    } catch (e) {
      toast.error(messageOf(e));
    }
    await Promise.all([reload(), refreshWorkspaces()]);
  };

  if (!data) return <Waiting error={error} />;
  return (
    <>
      <p className="my-4 text-sm text-muted-foreground">
        You see every workspace here, but not what is in it. To open one, add yourself; that shows
        in Activity.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Workspace</TableHead><TableHead>People</TableHead>
            <TableHead className="text-right">Documents</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((w) => (
            <TableRow key={w.id}>
              <TableCell className="font-medium">{w.name}</TableCell>
              <TableCell className="text-muted-foreground">
                {w.members.length
                  ? w.members.slice(0, 3).map((m) => (m.role === "owner" ? `${m.name} (owner)` : m.name)).join(", ") +
                    (w.members.length > 3 ? ` and ${w.members.length - 3} more` : "")
                  : "Nobody"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{w.document_count}</TableCell>
              <TableCell className="space-x-2 whitespace-nowrap text-right">
                <Button variant="outline" size="sm" onClick={() => setSharing(w)}>People</Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleting(w)}>Delete</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ShareWorkspace workspace={sharing} onClose={() => { setSharing(null); void reload(); }} />
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes its {deleting?.document_count} document(s) and everyone's conversations in it,
              for all {deleting?.members.length} member(s). It can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleting) void remove(deleting); }}>
              Delete workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---------------------------------------------------------------------------

function Activity() {
  const [entries, setEntries] = useState<api.ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (before?: number) => {
    setBusy(true);
    try {
      const r = await api.listActivity(before);
      setEntries((prev) => (before && prev ? [...prev, ...r.entries] : r.entries));
      setMore(r.more);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }, []);
  const back = useBackAgain();
  useEffect(() => {
    void load();
  }, [load, back]);

  if (!entries) return <Waiting error={error} />;
  return (
    <>
      <p className="my-4 text-sm text-muted-foreground">
        Sign-ins, accounts, sharing, files added or deleted, and settings. Questions and answers are
        not recorded here.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>What</TableHead>
            <TableHead>Workspace</TableHead><TableHead>Details</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((e) => (
            <TableRow key={e.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{when(e.at)}</TableCell>
              <TableCell>{e.who}</TableCell>
              <TableCell>{e.action}</TableCell>
              <TableCell>{e.workspace}</TableCell>
              <TableCell className="break-words text-muted-foreground">{e.detail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {more && (
        <Button variant="outline" className="mt-4" disabled={busy}
          onClick={() => void load(entries[entries.length - 1].id)}>
          Show older
        </Button>
      )}
    </>
  );
}
