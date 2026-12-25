import { useCallback, useEffect, useState } from "react";
import { Loader2, UserPlus, X } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Command, CommandEmpty, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/components/AccountGate";
import { useMindvault } from "@/context/MindvaultContext";
import * as api from "@/lib/api/mindvault";

/** Choose who belongs to a workspace. For its owners and for admins. */
export function ShareWorkspace({ workspace, onClose }: {
  workspace: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const { user } = useAccount();
  const { refreshWorkspaces } = useMindvault();
  const [data, setData] = useState<api.WorkspaceMembers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const id = workspace?.id;

  const run = useCallback(async (action: () => Promise<api.WorkspaceMembers>) => {
    setBusy(true);
    setError(null);
    try {
      setData(await action());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    setData(null);
    if (id) void run(() => api.listMembers(id));
  }, [id, run]);

  const change = async (personId: string, action: () => Promise<api.WorkspaceMembers>) => {
    const ok = await run(action);
    if (!ok || personId !== user.id) return;
    await refreshWorkspaces();                         // it changed what you can open yourself
  };

  const removeMember = async (personId: string) => {
    if (!id) return;
    await change(personId, () => api.removeMember(id, personId));
    if (personId === user.id && user.role !== "admin") onClose();
  };

  return (
    <Dialog open={workspace !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pr-6">People in “{workspace?.name}”</DialogTitle>
          <DialogDescription>
            They can read every document here and ask questions about them. Conversations stay
            private to the person who started them.
          </DialogDescription>
        </DialogHeader>
        {!data && !error && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        {data && id && (
          <>
            <ul className="max-h-72 divide-y divide-border overflow-y-auto">
              {data.members.length === 0 && (
                <li className="py-2 text-sm text-muted-foreground">Nobody belongs to this workspace yet.</li>
              )}
              {data.members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {m.name}
                      {m.id === user.id && " (you)"}
                      {!m.active && <span className="font-normal text-muted-foreground"> · switched off</span>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                  </div>
                  <Select
                    value={m.role}
                    disabled={busy || !m.active}
                    onValueChange={(role) => void change(m.id, () => api.setMember(id, m.id, role as api.MemberRole))}
                  >
                    <SelectTrigger className="h-8 w-28 text-xs" aria-label={`Role of ${m.name}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Member</SelectItem>
                      <SelectItem value="owner">Owner</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busy}
                    aria-label={`Remove ${m.name}`} title="Remove" onClick={() => void removeMember(m.id)}>
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Owners can also choose who belongs to it, delete anyone's documents in it and delete the
              whole workspace.
            </p>
            <Popover open={picking} onOpenChange={setPicking}>
              <PopoverTrigger asChild>
                <Button variant="outline" disabled={busy || data.others.length === 0}>
                  <UserPlus className="h-4 w-4" />
                  {data.others.length ? "Add someone" : "Everyone is already here"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0" align="start">
                <Command>
                  <CommandInput placeholder="Name or email" />
                  <CommandList>
                    <CommandEmpty>Nobody with that name. An admin can add new people.</CommandEmpty>
                    {data.others.map((p) => (
                      <CommandItem key={p.id} value={`${p.name} ${p.email}`}
                        onSelect={() => {
                          setPicking(false);
                          void change(p.id, () => api.setMember(id, p.id, "member"));
                        }}>
                        <span className="min-w-0">
                          <span className="block truncate">{p.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
