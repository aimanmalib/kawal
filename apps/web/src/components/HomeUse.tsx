// "Use so far" on the home page: what came from outside the project next to the project's own, read live from
// /v1/stats. Zeros are shown as zeros with a way to try Kawal; nothing is estimated (PRD 4.11, K16).
import { usageStats, type ApiStats } from "../lib/api";
import { groupInt } from "../lib/format";
import { useT } from "../lib/locale";
import { useFetch } from "../lib/useFetch";
import { Icon } from "./Icon";
import { Link } from "./Link";

type Row = {
  key: "wallets" | "swaps" | "checks";
  outside: number | null;
  own: number | null;
};

/** Outside against own for each row; `null` = not read (router not deployed or unread) or not counted. */
export function usageRows(s: ApiStats): Row[] {
  const sw = s.swaps && s.swaps.deployed ? s.swaps : null;
  return [
    {
      key: "wallets",
      outside: sw ? sw.wallets : null,
      own: s.excludes.internalWallets.length,
    },
    {
      key: "swaps",
      outside: sw ? sw.swaps : null,
      own: sw ? sw.internalSwaps : null,
    },
    {
      key: "checks",
      outside: (s.counters.previews ?? 0) + (s.counters.tokenChecks ?? 0),
      own: null,
    },
  ];
}

function Table({ s }: { s: ApiStats }) {
  const { t } = useT();
  const rows = usageRows(s);
  const none = rows.every((r) => !r.outside);
  return (
    <>
      <div className="use-table">
        <table className="ledger" data-testid="home-use-table">
          <caption className="sr-only">
            {t("web.home.useSoFar.caption")}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("web.home.useSoFar.what")}</th>
              <th scope="col" className="num">
                {t("web.home.useSoFar.outside")}
              </th>
              <th scope="col" className="num">
                {t("web.home.useSoFar.own")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-row={r.key}>
                <th scope="row">{t("web.home.useSoFar.rows." + r.key)}</th>
                <td className="num use-outside">
                  {r.outside === null ? "—" : groupInt(r.outside)}
                </td>
                <td className="num use-own">
                  {r.own === null ? (
                    <span className="use-nc">
                      {t("web.home.useSoFar.ownChecks")}
                    </span>
                  ) : (
                    groupInt(r.own)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">{t("web.home.useSoFar.ownNote")}</p>
      {none && (
        <p className="use-zero" data-testid="home-use-zero">
          <span>{t("web.home.useSoFar.zero")}</span>
          <Link href="/tokens" className="btn btn-quiet">
            {t("web.home.useSoFar.try")}
          </Link>
        </p>
      )}
    </>
  );
}

export function HomeUse() {
  const { t, locale } = useT();
  const state = useFetch((lang) => usageStats(lang), locale, "home-use");
  return (
    <section aria-labelledby="use-h" className="story" data-testid="home-use">
      <h2 id="use-h" className="sec-lg">
        {t("web.home.useSoFar.title")}
      </h2>
      <p className="who-lede">{t("web.home.useSoFar.body")}</p>
      {state.kind === "loading" && (
        <p className="muted small" role="status">
          {t("web.home.useSoFar.loading")}
        </p>
      )}
      {state.kind === "error" && (
        <p className="muted small">{t("web.home.useSoFar.unread")}</p>
      )}
      {state.kind === "done" && <Table s={state.data} />}
      <Link href="/stats" className="who-link">
        {t("web.home.useSoFar.link")}
        <Icon name="arrow" size={16} />
      </Link>
    </section>
  );
}
