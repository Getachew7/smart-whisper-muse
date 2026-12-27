import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import * as api from "@/lib/api/mindvault";
import { UNREACHABLE, useIsDown } from "@/lib/connection";

/** One message for the whole app when the server is off. It goes by itself when it is back. */
export function ServerBanner() {
  const down = useIsDown();

  // Notice it also while nobody clicks anything.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void api.checkServer();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!down) return null;
  return (
    <div role="status" className="flex shrink-0 items-center justify-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-[13px]">
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-destructive" />
      <p>
        <span className="font-medium">{UNREACHABLE}</span>{" "}
        <span className="text-muted-foreground">
          This does not change your documents. Trying again… If it takes long, tell the person who runs MindVault.
        </span>
      </p>
    </div>
  );
}
