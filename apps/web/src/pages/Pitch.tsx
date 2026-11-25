// /pitch: the pitch deck. Slides come from deck/kandungan.json (Malay: deck/kandungan.ms.json), the same file the
// deck engine prints to docs/deck.pdf, so the page and the PDF cannot say different things. On screen each slide
// is at least 16:9 and grows with its text; on a phone the slides stack and scroll.
import deckPdf from "../../../../docs/deck.pdf?url";
import { deckFor, deckImage, linkParts, type DeckSlide } from "../lib/deck";
import { useT } from "../lib/locale";

function Linked({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) =>
        "href" in p ? (
          <a key={i} href={p.href}>
            {p.href}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function SlideBody({ s }: { s: DeckSlide }) {
  if (s.jenis === "angka" && s.angka) {
    return (
      <dl className="slide-figures">
        {s.angka.map((a) => (
          <div key={a.nilai + a.label}>
            <dt className="mono">{a.nilai}</dt>
            <dd>
              <Linked text={a.label} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  const src = s.gambar ? deckImage(s.gambar) : null;
  if (!s.poin?.length && !src) return null;
  return (
    <div className={src ? "slide-body slide-body-figure" : "slide-body"}>
      {s.poin?.length ? (
        <ul className="slide-points">
          {s.poin.map((p) => (
            <li key={p}>
              <Linked text={p} />
            </li>
          ))}
        </ul>
      ) : null}
      {src && (
        <figure className="slide-figure">
          <img src={src} alt={s.kapsyen ?? s.tajuk} />
          {s.kapsyen && <figcaption>{s.kapsyen}</figcaption>}
        </figure>
      )}
    </div>
  );
}

export function Pitch() {
  const { t, locale } = useT();
  const deck = deckFor(locale);
  const total = String(deck.slaid.length).padStart(2, "0");
  return (
    <div className="pitch">
      <div className="pitch-head">
        <h1 className="pitch-title">{t("web.pitch.label")}</h1>
        <a
          className="pitch-pdf"
          href={deckPdf}
          download="kawal-deck.pdf"
          data-testid="pitch-pdf"
        >
          {t("web.pitch.pdf")}
        </a>
      </div>
      {deck.slaid.map((s, i) => (
        <section
          key={s.id}
          className={s.jenis === "kulit" ? "slide slide-cover" : "slide"}
          aria-labelledby={"slide-" + s.id}
          data-testid="slide"
          data-slide={s.id}
        >
          <p className="slide-chrome mono">
            <span>
              {String(i + 1).padStart(2, "0")} / {total}
            </span>
            {s.kriteria && <span>{s.kriteria}</span>}
          </p>
          <h2 id={"slide-" + s.id}>{s.tajuk}</h2>
          {s.lead && (
            <p className="slide-lead">
              <Linked text={s.lead} />
            </p>
          )}
          <SlideBody s={s} />
          {s.kaki?.length ? (
            <div className="slide-foot">
              {s.kaki.map((k) => (
                <p key={k}>
                  <Linked text={k} />
                </p>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
