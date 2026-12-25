import { useEffect, useState } from "react";
import * as api from "@/lib/api/mindvault";

/** The active model and which outside services get content. Follows changes made in Settings
 *  or the composer. Null until known. */
export function useModelInfo(): api.ModelInfo | null {
  const [info, setInfo] = useState<api.ModelInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getModelInfo()
        .then((i) => !cancelled && setInfo(i))
        .catch(() => {
          /* say nothing rather than something that may be wrong */
        });
    void load();
    window.addEventListener("mindvault:settings-changed", load);
    return () => {
      cancelled = true;
      window.removeEventListener("mindvault:settings-changed", load);
    };
  }, []);
  return info;
}
