// "Share this report" on /token/<address>: the system share sheet where the browser has one (Web Share API),
// otherwise the link is copied; where neither works the link is shown to copy by hand. The link is built from
// config/share.json origin (never from the page's host) so the preview card (og:image) is the site's own.
import { useState } from "react";
import share from "../../../../config/share.json";
import { useT } from "../lib/locale";
import { Icon } from "./Icon";

/** Public link to one token's report. */
export const reportUrl = (token: string) =>
  new URL("/token/" + token, share.origin).href;

type Shared =
  { kind: "idle" } | { kind: "copied" } | { kind: "manual"; url: string };

export function ShareReport({
  token,
  symbol,
}: {
  token: string;
  symbol: string;
}) {
  const { t } = useT();
  const [done, setDone] = useState<Shared>({ kind: "idle" });
  const url = reportUrl(token);

  const run = async () => {
    const text = t("web.token.share.text", { symbol });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: text, text, url });
        return setDone({ kind: "idle" });
      } catch (e) {
        // Closing the share sheet is a choice, not a failure.
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setDone({ kind: "copied" });
    } catch {
      setDone({ kind: "manual", url });
    }
  };

  return (
    <div className="share-report">
      <button
        type="button"
        className="btn btn-quiet"
        onClick={run}
        data-testid="token-share"
      >
        <Icon name="share" size={18} />
        {t("web.token.share.button")}
      </button>
      <p
        className="small share-note"
        role="status"
        data-testid="token-share-note"
      >
        {done.kind === "copied" && t("web.token.share.copied")}
        {done.kind === "manual" && (
          <span className="mono wrap">
            {t("web.token.share.manual", { url: done.url })}
          </span>
        )}
      </p>
    </div>
  );
}
