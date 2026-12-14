"use client";
import { useCallback, useEffect, useRef, useState, CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, Me, TEASER } from "@/lib/client";
import { Fragment, toCodePoints, toUtf16 } from "@/lib/book-format";
import { paginate, Screen } from "@/lib/paginate";
import styles from "./Reader.module.css";
type Page = {
  totalCharacters: number;
  charactersBefore: number;
  bookVersion: string;
  pdfPage: number;
  fragments: Fragment[];
  copyCode?: string;
};
type Anchor = {
  bookVersion: string;
  sectionId: number;
  blockId: string;
  offset: number;
  pdfPage: number;
  mode: "scroll" | "pages";
  revision: number;
  sequence: number;
};
type Settings = {
  size: number;
  line: number;
  width: number;
  serif: boolean;
  theme: string;
  mode: "scroll" | "pages";
  motion: boolean;
};
type Mark = Anchor & { id: string };
type Toc = { number: number; title: string; startPage: number };
const defaults: Settings = {
  size: 19,
  line: 1.6,
  width: 64,
  serif: true,
  theme: "paper",
  mode: "pages",
  motion: true,
};
function FragmentView({ f }: { f: Fragment }) {
  const props = {
    "data-block": f.id,
    "data-offset": f.offset,
    "data-section": f.sectionId,
  };
  return f.kind === "title" ? (
    <h1 {...props}>{f.text}</h1>
  ) : f.kind === "rubric" ? (
    <p
      className={styles.rubric}
      aria-label={f.sectionId === 0 ? "Предисловие" : `Глава ${f.sectionId}`}
      {...props}
    >
      {f.text}
    </p>
  ) : f.kind === "subtitle" ? (
    <h2 {...props}>{f.text}</h2>
  ) : (
    <p {...props}>{f.text || "\u00a0"}</p>
  );
}
export default function Reader({ preview = false }: { preview?: boolean }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null),
    [pages, setPages] = useState<Page[]>([]),
    [number, setNumber] = useState(preview ? 2 : 3),
    [scrollSection, setScrollSection] = useState(0),
    [withinPage, setWithinPage] = useState(0),
    [screens, setScreens] = useState<Screen[]>([]),
    [screen, setScreen] = useState(0),
    [settings, setSettings] = useState<Settings>(defaults),
    [ready, setReady] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [panel, setPanel] = useState<"settings" | "toc" | "jump" | null>(null),
    [toc, setToc] = useState<Toc[]>([]),
    [bookmarks, setBookmarks] = useState<Mark[]>([]),
    [hidden, setHidden] = useState(false),
    [status, setStatus] = useState(""),
    [conflict, setConflict] = useState<Anchor | null>(null),
    [jump, setJump] = useState(""),
    [cover, setCover] = useState(false),
    [previous, setPrevious] = useState<Anchor | null>(null);
  const viewport = useRef<HTMLDivElement>(null),
    measure = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLElement | null>(null),
    anchor = useRef<Anchor | null>(null),
    restore = useRef<Anchor | null>(null),
    meRef = useRef<Me | null>(null),
    seq = useRef(0),
    revision = useRef(0),
    saving = useRef(false),
    dirty = useRef(false),
    request = useRef(0),
    lastSave = useRef(0),
    scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    touch = useRef<{ x: number; y: number } | null>(null),
    pendingEnd = useRef(false),
    loadingNext = useRef(false),
    conflicted = useRef(false);
  const current = pages.find((p) => p.pdfPage === number) || pages[0];
  const activeFragments =
    settings.mode === "pages"
      ? screens[screen] || []
      : current?.fragments || [];
  const offsetInPage = (list: Fragment[], blockId: string, offset: number) => {
    let count = 0;
    for (const f of list) {
      if (f.id === blockId) return count + Math.max(0, offset - f.offset);
      count += Array.from(f.text).length;
    }
    return 0;
  };
  const displayed = activeFragments[0];
  const percent = cover
    ? 0
    : Math.min(
        100,
        Math.round(
          (((current?.charactersBefore || 0) +
            (settings.mode === "scroll"
              ? withinPage
              : current && displayed
                ? offsetInPage(
                    current.fragments,
                    displayed.id,
                    displayed.offset,
                  )
                : 0)) /
            Math.max(1, current?.totalCharacters || 1)) *
            100,
        ),
      );
  const title =
    settings.mode === "scroll"
      ? current?.fragments.find((f) => f.sectionId === scrollSection) ||
        current?.fragments[0]
      : activeFragments[0] || current?.fragments[0];
  const save = useCallback(
    async (keepalive = false) => {
      const a = anchor.current,
        m = meRef.current;
      if (
        preview ||
        !a ||
        a.pdfPage === 2 ||
        !m?.userId ||
        !dirty.current ||
        saving.current ||
        conflicted.current ||
        (document.hidden && !keepalive)
      )
        return;
      saving.current = true;
      dirty.current = false;
      const payload = {
        ...a,
        revision: revision.current,
        sequence: ++seq.current,
      };
      try {
        const result = await api<{ progress: Anchor }>(
          "reader/progress",
          { method: "PUT", body: JSON.stringify(payload), keepalive },
          m.csrf,
        );
        revision.current = result.progress.revision;
        anchor.current = { ...anchor.current!, revision: revision.current };
        setStatus("Сохранено");
        lastSave.current = Date.now();
      } catch (e) {
        const err = e as Error & {
          status?: number;
          data?: { progress: Anchor };
        };
        if (err.status === 409) {
          conflicted.current = true;
          setConflict(err.data?.progress || null);
          setStatus("Выберите место чтения");
        } else {
          dirty.current = true;
          setStatus("Нет связи · место сохранено на устройстве");
        }
      } finally {
        saving.current = false;
      }
    },
    [preview],
  );
  const remember = useCallback(
    (a: Anchor) => {
      if (preview || a.pdfPage === 2) return;
      anchor.current = a;
      dirty.current = true;
      const m = meRef.current;
      if (m?.userId)
        localStorage.setItem(`reading:${m.userId}`, JSON.stringify(a));
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(
        () => void save(),
        Date.now() - lastSave.current > 5000 ? 0 : 700,
      );
    },
    [preview, save],
  );
  const load = useCallback(
    async (n: number, a?: Anchor, append = false, prepend = false) => {
      if (
        n < 2 ||
        n > 56 ||
        (preview && n !== 2) ||
        ((append || prepend) && loadingNext.current)
      )
        return;
      if (append || prepend) loadingNext.current = true;
      const id = ++request.current;
      if (!append && !prepend) {
        setLoading(true);
        setPages([]);
        setScreens([]);
      }
      setError("");
      try {
        const p = await api<Page>(
          preview
            ? "book/preview"
            : `reader/pages/${n}${a?.bookVersion ? `?version=${a.bookVersion}` : ""}`,
        );
        if (id !== request.current) return;
        restore.current = a || null;
        if (!append && !prepend) {
          setPages([p]);
          setNumber(n);
          setScreen(0);
        } else if (prepend) {
          const v = viewport.current;
          setPages((old) => [p, ...old.slice(0, 1)]);
          requestAnimationFrame(() => {
            const first = v?.querySelector<HTMLElement>("[data-page]");
            if (v && first) v.scrollTop += first.getBoundingClientRect().height;
          });
        } else {
          const v = viewport.current;
          setPages((old) => {
            if (old.length >= 2 && v) {
              const first = v.querySelector<HTMLElement>("[data-page]");
              if (first && !first.contains(document.activeElement)) {
                const height = first.getBoundingClientRect().height;
                requestAnimationFrame(() => {
                  v.scrollTop = Math.max(0, v.scrollTop - height);
                });
                return [...old.slice(1), p];
              }
            }
            return [...old, p];
          });
        }
        loadingNext.current = false;
        setLoading(false);
      } catch (e) {
        if (id !== request.current) return;
        loadingNext.current = false;
        setPages([]);
        setLoading(false);
        setError((e as Error).message);
      }
    },
    [preview],
  );
  useEffect(() => {
    let live = true;
    async function init() {
      try {
        const stored = localStorage.getItem("readerSettings");
        const config = stored
          ? { ...defaults, ...JSON.parse(stored) }
          : {
              ...defaults,
              mode: matchMedia("(max-width: 700px)").matches
                ? "scroll"
                : "pages",
            };
        setSettings(config);
        const [m, t] = await Promise.all([
          api<Me>("me"),
          api<Toc[]>("book/toc"),
        ]);
        if (!live) return;
        setMe(m);
        meRef.current = m;
        setToc(t);
        setReady(true);
        if (!preview && !m.access) {
          setLoading(false);
          setError(
            m.userId
              ? "Для чтения нужна покупка"
              : "Войдите, чтобы открыть книгу",
          );
          return;
        }
        let saved: Anchor | null = null;
        if (!preview) {
          saved = await api<Anchor | null>("reader/progress");
          revision.current = saved?.revision || 0;
          seq.current = saved?.sequence || 0;
          const local = localStorage.getItem(`reading:${m.userId}`);
          if (local) {
            const a = JSON.parse(local) as Anchor;
            if (
              saved &&
              (a.blockId !== saved.blockId || a.offset !== saved.offset)
            ) {
              conflicted.current = true;
              setConflict(saved);
              saved = a;
            } else if (!saved) saved = a;
          }
          setBookmarks(await api<Mark[]>("reader/bookmarks"));
        }
        const query = Number(new URLSearchParams(location.search).get("page"));
        const n = preview
          ? 2
          : query >= 2 && query <= 56
            ? query
            : saved?.pdfPage || 3;
        await load(n, query ? undefined : saved || undefined);
      } catch (e) {
        setError((e as Error).message);
        setLoading(false);
      }
    }
    void init();
    return () => {
      live = false;
    };
  }, [load, preview]);
  useEffect(() => {
    const low = () => {
      if (innerHeight < 420 && settings.mode === "pages") {
        restore.current = anchor.current;
        setSettings((s) => ({ ...s, mode: "scroll" }));
      }
    };
    low();
    window.addEventListener("resize", low);
    return () => window.removeEventListener("resize", low);
  }, [settings.mode]);
  useEffect(() => {
    if (ready) localStorage.setItem("readerSettings", JSON.stringify(settings));
  }, [settings, ready]);
  useEffect(() => {
    const el = measure.current,
      v = viewport.current;
    if (!el || !v || !current || settings.mode !== "pages") return;
    let canceled = false;
    const calculate = async () => {
      await document.fonts.ready;
      if (canceled) return;
      const a = restore.current || anchor.current;
      const result = paginate(
        el,
        current.fragments,
        Math.max(90, v.clientHeight - 60),
      );
      setScreens(result);
      let index = 0;
      if (pendingEnd.current) {
        index = result.length - 1;
        pendingEnd.current = false;
      } else if (a && a.pdfPage === current.pdfPage) {
        index = result.findIndex((s) =>
          s.some(
            (f) =>
              f.id === a.blockId &&
              f.offset <= a.offset &&
              f.offset + Array.from(f.text).length > a.offset,
          ),
        );
        if (index < 0) index = 0;
      }
      setScreen(index);
      restore.current = null;
    };
    void calculate();
    const observer = new ResizeObserver(() => void calculate());
    observer.observe(v);
    return () => {
      canceled = true;
      observer.disconnect();
    };
  }, [current, settings]);
  useEffect(() => {
    if (!current || loading || settings.mode !== "pages") return;
    const f = screens[screen]?.[0];
    const previousAnchor = anchor.current;
    const retainsAnchor =
      previousAnchor?.pdfPage === current.pdfPage &&
      screens[screen]?.some(
        (fragment) =>
          fragment.id === previousAnchor.blockId &&
          fragment.offset <= previousAnchor.offset &&
          fragment.offset + Array.from(fragment.text).length >
            previousAnchor.offset,
      );
    if (f)
      remember({
        bookVersion: current.bookVersion,
        sectionId: retainsAnchor ? previousAnchor.sectionId : f.sectionId,
        blockId: retainsAnchor ? previousAnchor.blockId : f.id,
        offset: retainsAnchor ? previousAnchor.offset : f.offset,
        pdfPage: current.pdfPage,
        mode: "pages",
        revision: revision.current,
        sequence: seq.current,
      });
  }, [screen, screens, current, loading, remember, settings.mode]);
  const readScrollAnchor = useCallback(() => {
    const v = viewport.current;
    if (!v) return;
    const top = v.getBoundingClientRect().top + 24;
    const els = Array.from(v.querySelectorAll<HTMLElement>("[data-block]"));
    const el = els.find((e) => e.getBoundingClientRect().bottom > top);
    if (!el) return;
    const page = el.closest<HTMLElement>("[data-page]");
    const n = Number(page?.dataset.page);
    const p = pages.find((p) => p.pdfPage === n);
    if (!p) return;
    const node = el.firstChild;
    let offset = 0;
    if (node?.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || "",
        range = document.createRange();
      let low = 0,
        high = text.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        range.setStart(node, mid);
        range.setEnd(node, Math.min(mid + 1, text.length));
        const r = range.getClientRects()[0];
        if (r && r.bottom <= top) low = mid + 1;
        else high = mid;
      }
      offset = toCodePoints(text, low);
    }
    const a: Anchor = {
      bookVersion: p.bookVersion,
      sectionId: Number(el.dataset.section),
      blockId: el.dataset.block!,
      offset: Number(el.dataset.offset) + offset,
      pdfPage: n,
      mode: "scroll",
      revision: revision.current,
      sequence: seq.current,
    };
    anchor.current = a;
    setNumber(n);
    setScrollSection(a.sectionId);
    setWithinPage(offsetInPage(p.fragments, a.blockId, a.offset));
    remember(a);
  }, [pages, remember]);
  useEffect(() => {
    if (settings.mode !== "scroll" || !pages.length) return;
    const a = restore.current;
    let canceled = false;
    void document.fonts.ready.then(() => {
      if (canceled) return;
      const v = viewport.current;
      if (!v) return;
      if (a) {
        const el = Array.from(
          v.querySelectorAll<HTMLElement>("[data-block]"),
        ).find((el) => el.dataset.block === a.blockId);
        if (el?.firstChild) {
          const range = document.createRange();
          const offset = Math.max(0, a.offset - Number(el.dataset.offset));
          const at = toUtf16(el.textContent || "", offset);
          range.setStart(
            el.firstChild,
            Math.min(at, el.firstChild.textContent?.length || 0),
          );
          range.collapse(true);
          const r = range.getBoundingClientRect();
          v.scrollTop += r.top - v.getBoundingClientRect().top - 24;
        } else setStatus("Открыто ближайшее место в главе");
        restore.current = null;
      }
      readScrollAnchor();
    });
    return () => {
      canceled = true;
    };
  }, [pages, settings, readScrollAnchor]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden || !preview) setHidden(true);
      if (document.hidden) void save(true);
      else if (!preview) {
        void api<Me>("me")
          .then((m) => {
            if (!m.access) {
              setPages([]);
              if (meRef.current?.userId)
                localStorage.removeItem(`reading:${meRef.current.userId}`);
              setError("Доступ закрыт. Войдите снова.");
            }
            setHidden(false);
          })
          .catch(() => {
            setPages([]);
            setError("Не удалось проверить доступ. Повторите вход.");
          });
      }
    };
    const pagehide = () => void save(true);
    const pageshow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setHidden(true);
        onVisibility();
      }
    };
    const online = () => void save();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("pageshow", pageshow);
    window.addEventListener("online", online);
    const periodic = setInterval(() => void save(), 5000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("pageshow", pageshow);
      window.removeEventListener("online", online);
      clearInterval(periodic);
    };
  }, [save, preview]);
  function navigate(n: number, a?: Anchor) {
    if (anchor.current) setPrevious(anchor.current);
    void save();
    setCover(n === 1);
    if (n !== 1) void load(n, a);
  }
  const turn = useCallback(
    (dir: number) => {
      if (settings.mode !== "pages" || panel || loading) return;
      if (dir > 0 && screen < screens.length - 1) setScreen(screen + 1);
      else if (dir < 0 && screen > 0) setScreen(screen - 1);
      else if (number + dir >= 2 && number + dir <= 56 && !preview) {
        pendingEnd.current = dir < 0;
        void load(number + dir);
      }
    },
    [
      settings.mode,
      panel,
      loading,
      screen,
      screens.length,
      number,
      preview,
      load,
    ],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest("input,button,a,select,textarea") ||
        panel
      )
        return;
      const d = ["ArrowRight", "PageDown", " "].includes(e.key)
        ? 1
        : ["ArrowLeft", "PageUp"].includes(e.key)
          ? -1
          : 0;
      if (d && settings.mode === "pages") {
        e.preventDefault();
        turn(d);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [turn, panel, settings.mode]);
  useEffect(() => {
    if (panel) dialog.current?.showModal();
    else if (dialog.current?.open) {
      dialog.current.close();
      trigger.current?.focus();
    }
  }, [panel]);
  function openPanel(p: typeof panel, e: React.MouseEvent<HTMLButtonElement>) {
    trigger.current = e.currentTarget;
    setPanel(p);
  }
  function change(p: Partial<Settings>) {
    restore.current = anchor.current;
    if (p.mode === "scroll") setScreens([]);
    if (p.mode && current) {
      setPages([current]);
    }
    setSettings((s) => ({ ...s, ...p }));
  }
  async function bookmark() {
    if (!me?.access) {
      setStatus("Закладки доступны после входа и покупки");
      return;
    }
    const a = anchor.current;
    if (!a) return;
    const existing = bookmarks.find(
      (b) => b.pdfPage === a.pdfPage && b.blockId === a.blockId,
    );
    try {
      if (existing)
        await api(
          "reader/bookmarks",
          { method: "DELETE", body: JSON.stringify({ id: existing.id }) },
          me.csrf,
        );
      else
        await api(
          "reader/bookmarks",
          { method: "POST", body: JSON.stringify(a) },
          me.csrf,
        );
      setBookmarks(await api<Mark[]>("reader/bookmarks"));
    } catch (e) {
      setStatus((e as Error).message);
    }
  }
  const protect = (e: React.SyntheticEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest(".protected")) e.preventDefault();
  };
  const copyProtection = (e: React.ClipboardEvent) => {
    const selection = getSelection();
    if (!selection) return;
    const range = selection.rangeCount ? selection.getRangeAt(0) : null;
    if (
      range &&
      Array.from(document.querySelectorAll(".protected")).some((el) =>
        range.intersectsNode(el),
      )
    )
      e.preventDefault();
  };
  const bookStyle = {
    "--reader-size": `${settings.size}px`,
    "--reader-line": settings.line,
    "--reader-width": `${settings.width}ch`,
    "--reader-font": settings.serif ? "var(--serif)" : "var(--sans)",
  } as CSSProperties;
  return (
    <div
      className={styles.reader}
      data-theme={settings.theme}
      data-motion={settings.motion}
      data-print-free={number === 56}
      style={bookStyle}
      onCopy={copyProtection}
      onCut={copyProtection}
    >
      <header className={styles.top}>
        <button aria-label="Оглавление" onClick={(e) => openPanel("toc", e)}>
          <span className={styles.menuIcon}>☰</span>
          <span className={styles.desktopLabel}>Оглавление</span>
        </button>
        <div className={styles.title} key={title?.sectionId}>
          <span>
            {title
              ? `${title.sectionId > 0 && title.sectionId < 22 ? `Глава ${title.sectionId} · ` : ""}${title.title}`
              : "Книга"}
          </span>
          <i />
        </div>
        <div className={styles.tools}>
          <button
            aria-label="Добавить или снять закладку"
            onClick={() => void bookmark()}
            aria-pressed={bookmarks.some((b) => b.pdfPage === number)}
          >
            <svg
              width="18"
              height="22"
              viewBox="0 0 18 22"
              fill={
                bookmarks.some((b) => b.pdfPage === number)
                  ? "currentColor"
                  : "none"
              }
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <path d="M3 2h12v18l-6-4-6 4z" />
            </svg>
          </button>
          <button
            aria-label="Настройки чтения"
            onClick={(e) => openPanel("settings", e)}
          >
            Аа
          </button>
        </div>
      </header>
      <div
        className={styles.viewport}
        ref={viewport}
        onScroll={() => {
          if (settings.mode !== "scroll") return;
          if (!scrollTimer.current)
            scrollTimer.current = setTimeout(() => {
              scrollTimer.current = null;
              readScrollAnchor();
            }, 250);
          const v = viewport.current,
            last = pages.at(-1);
          if (
            v &&
            !loading &&
            !preview &&
            v.scrollTop < 100 &&
            pages[0]?.pdfPage > 2
          ) {
            void load(pages[0].pdfPage - 1, undefined, false, true);
            return;
          }
          if (
            v &&
            last &&
            !loading &&
            !preview &&
            last.pdfPage < 56 &&
            v.scrollHeight - v.scrollTop - v.clientHeight < 400 &&
            !pages.some((p) => p.pdfPage === last.pdfPage + 1)
          )
            void load(last.pdfPage + 1, undefined, true);
        }}
        onTouchStart={(e) => {
          if (
            e.touches.length === 1 &&
            e.touches[0].clientX > 25 &&
            e.touches[0].clientX < innerWidth - 25 &&
            !(e.target as HTMLElement).closest("input,button,a,select")
          )
            touch.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
            };
          else touch.current = null;
        }}
        onTouchEnd={(e) => {
          const t = touch.current;
          touch.current = null;
          if (!t || number === 56) return;
          const dx = e.changedTouches[0].clientX - t.x,
            dy = e.changedTouches[0].clientY - t.y;
          if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 2)
            turn(dx < 0 ? 1 : -1);
        }}
      >
        {error ? (
          <div className={styles.state}>
            <p>{error}</p>
            <Link
              className="primary"
              href={me?.userId ? "/checkout" : "/login"}
            >
              {me?.userId ? "Открыть книгу" : "Войти"}
            </Link>
            <button className="secondary" onClick={() => void load(number)}>
              Повторить
            </button>
            <Link href="/">К обложке</Link>
          </div>
        ) : loading ? (
          <div className={styles.state} role="status">
            Открываем страницу…
          </div>
        ) : cover ? (
          <div className={styles.cover}>
            <img
              src="/art/cover-480.webp"
              width="240"
              height="360"
              alt="Обложка «Без похоти»"
            />
            <button className="secondary" onClick={() => setCover(false)}>
              Вернуться к чтению
            </button>
          </div>
        ) : (
          <>
            <div className={styles.column}>
              {settings.mode === "pages" ? (
                <article
                  className={`${styles.text} ${number !== 56 ? "protected" : ""}`}
                  key={`${number}:${screen}`}
                  onContextMenu={protect}
                  onDragStart={protect}
                >
                  {activeFragments.map((f, i) => (
                    <FragmentView key={`${f.id}:${i}`} f={f} />
                  ))}
                </article>
              ) : (
                pages.map((p) => (
                  <article
                    key={p.pdfPage}
                    data-page={p.pdfPage}
                    className={`${styles.text} ${p.pdfPage !== 56 ? "protected" : ""}`}
                    onContextMenu={protect}
                    onDragStart={protect}
                  >
                    {p.fragments.map((f, i) => (
                      <FragmentView key={`${f.id}:${i}`} f={f} />
                    ))}
                  </article>
                ))
              )}
              {preview &&
                (settings.mode === "scroll" ||
                  screen === screens.length - 1) && (
                  <section className={styles.previewEnd}>
                    <p className="eyebrow">ДАЛЬШЕ · ГЛАВА 1</p>
                    <h2>Шестнадцать мест</h2>
                    <p className="protected" onContextMenu={protect}>
                      {TEASER}
                    </p>
                    <Link
                      className="primary"
                      href={me?.access ? "/read" : "/checkout"}
                    >
                      {me?.access
                        ? "Читать первую главу"
                        : "Открыть всю книгу за 490 ₽"}
                    </Link>
                    <small>
                      Разовая покупка. Читайте на телефоне и компьютере.
                      <br />
                      Файл для скачивания не предоставляется.
                    </small>
                    <Link href="/login">Уже купили? Войти</Link>
                  </section>
                )}
              {number === 56 &&
                (settings.mode === "scroll" ||
                  screen === screens.length - 1) && (
                  <div className={styles.end}>
                    <button
                      className="secondary"
                      onClick={() => {
                        const text =
                          current?.fragments.map((f) => f.text).join("\n\n") ||
                          "";
                        void navigator.clipboard
                          .writeText(text)
                          .then(() => setStatus("Список скопирован"));
                      }}
                    >
                      Скопировать список
                    </button>
                    <button
                      className="textButton"
                      onClick={(e) => openPanel("toc", e)}
                    >
                      Вернуться к оглавлению
                    </button>
                  </div>
                )}
            </div>
            {current?.copyCode && number !== 56 && (
              <span className={styles.watermark} aria-hidden="true">
                {current.copyCode}
              </span>
            )}
          </>
        )}
      </div>
      <footer className={styles.bottom}>
        <div className={styles.progressTrack}>
          <div style={{ width: `${percent}%` }} />
        </div>
        <button
          aria-label="Предыдущий экран"
          onClick={() =>
            settings.mode === "pages" ? turn(-1) : navigate(number - 1)
          }
          disabled={(preview && screen === 0) || (number === 2 && screen === 0)}
        >
          ‹
        </button>
        <button
          className={styles.position}
          onClick={(e) => openPanel("jump", e)}
        >
          <span>
            Стр. {cover ? 1 : number} из 56 <b>· {percent}%</b>
          </span>
          <small>
            {settings.mode === "pages"
              ? `Экран ${screen + 1} из ${Math.max(1, screens.length)}`
              : "Прокрутка"}
            {status ? ` · ${status}` : ""}
          </small>
        </button>
        <button
          aria-label="Следующий экран"
          onClick={() =>
            settings.mode === "pages" ? turn(1) : navigate(number + 1)
          }
          disabled={
            (preview && screen === screens.length - 1) ||
            (number === 56 && screen === screens.length - 1)
          }
        >
          ›
        </button>
      </footer>
      <div
        className={`${styles.measure} ${styles.text} protected`}
        ref={measure}
        aria-hidden="true"
      >
        {current?.fragments.map((f, i) => (
          <FragmentView key={`${f.id}:${i}`} f={f} />
        ))}
      </div>
      <div className={styles.printRecommendations} aria-hidden="true">
        {current?.pdfPage === 56 &&
          current.fragments.map((f) =>
            f.kind === "title" ? (
              <h1 key={f.id}>{f.text}</h1>
            ) : f.kind === "subtitle" ? (
              <h2 key={f.id}>{f.text}</h2>
            ) : (
              <p key={f.id}>{f.text}</p>
            ),
          )}
      </div>
      <dialog
        ref={dialog}
        className={styles.panel}
        onCancel={() => setPanel(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setPanel(null);
        }}
      >
        <div className={styles.panelHeader}>
          <h2>
            {panel === "settings"
              ? "Настройки чтения"
              : panel === "toc"
                ? "Оглавление"
                : "Страница издания"}
          </h2>
          <button aria-label="Закрыть" onClick={() => setPanel(null)}>
            ×
          </button>
        </div>
        {panel === "settings" && (
          <div className={styles.settings}>
            <fieldset>
              <legend>Режим чтения</legend>
              <div>
                {(["pages", "scroll"] as const).map((mode) => (
                  <button
                    key={mode}
                    aria-pressed={settings.mode === mode}
                    onClick={() => change({ mode })}
                  >
                    {mode === "pages" ? "Страницы" : "Прокрутка"}
                  </button>
                ))}
              </div>
            </fieldset>
            <label>
              Размер текста · {settings.size} px
              <input
                type="range"
                min="16"
                max="32"
                value={settings.size}
                onChange={(e) => change({ size: +e.target.value })}
              />
            </label>
            <label>
              Межстрочный интервал · {settings.line}
              <input
                type="range"
                min="1.35"
                max="2"
                step=".05"
                value={settings.line}
                onChange={(e) => change({ line: +e.target.value })}
              />
            </label>
            <fieldset>
              <legend>Шрифт</legend>
              <div>
                <button
                  aria-pressed={settings.serif}
                  onClick={() => change({ serif: true })}
                >
                  С засечками
                </button>
                <button
                  aria-pressed={!settings.serif}
                  onClick={() => change({ serif: false })}
                >
                  Без засечек
                </button>
              </div>
            </fieldset>
            <label>
              Ширина строки
              <select
                value={settings.width}
                onChange={(e) => change({ width: +e.target.value })}
              >
                <option value="58">Узкая</option>
                <option value="64">Средняя</option>
                <option value="68">Широкая</option>
              </select>
            </label>
            <fieldset>
              <legend>Тема</legend>
              <div className={styles.themes}>
                {[
                  ["paper", "Бумага"],
                  ["light", "Светлая"],
                  ["dark", "Тёмная"],
                  ["system", "Системная"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={settings.theme === value}
                    onClick={() => change({ theme: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={settings.motion}
                onChange={(e) => change({ motion: e.target.checked })}
              />
              Плавные переходы
            </label>
            <button
              className="textButton"
              onClick={() =>
                change({
                  ...defaults,
                  mode: innerWidth < 700 ? "scroll" : "pages",
                })
              }
            >
              Сбросить настройки
            </button>
          </div>
        )}
        {panel === "toc" && (
          <>
            <Link className={styles.homeLink} href="/">
              К обложке
            </Link>
            <nav className={styles.toc}>
              {toc.map((t) => (
                <button
                  key={t.number}
                  aria-current={
                    title?.sectionId === t.number ? "location" : undefined
                  }
                  onClick={() => {
                    setPanel(null);
                    if (preview && t.number > 0)
                      router.push(
                        me?.access ? `/read?page=${t.startPage}` : "/checkout",
                      );
                    else navigate(t.startPage);
                  }}
                >
                  <span>
                    {t.number > 0 && t.number < 22 ? `${t.number}. ` : ""}
                    {t.title}
                  </span>
                  <small>{t.startPage}</small>
                </button>
              ))}
            </nav>
            {bookmarks.length > 0 && (
              <>
                <h3>Закладки</h3>
                {bookmarks.map((b) => (
                  <button
                    key={b.id}
                    className="textButton"
                    onClick={() => {
                      setPanel(null);
                      navigate(b.pdfPage, b);
                    }}
                  >
                    Стр. {b.pdfPage} · {toc[b.sectionId]?.title}
                  </button>
                ))}
              </>
            )}
            {me?.userId && (
              <>
                <button
                  className="textButton"
                  onClick={async () => {
                    await api(
                      "auth/logout",
                      { method: "POST", body: "{}" },
                      me.csrf,
                    );
                    localStorage.removeItem(`reading:${me.userId}`);
                    setPages([]);
                    setScreens([]);
                    router.replace("/");
                  }}
                >
                  Выйти
                </button>
                <button
                  className="textButton"
                  onClick={async () => {
                    await api(
                      "auth/logout",
                      { method: "POST", body: '{"all":true}' },
                      me.csrf,
                    );
                    localStorage.removeItem(`reading:${me.userId}`);
                    setPages([]);
                    setScreens([]);
                    router.replace("/");
                  }}
                >
                  Выйти на всех устройствах
                </button>
              </>
            )}
          </>
        )}
        {panel === "jump" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(jump);
              if (n >= 1 && n <= 56) {
                setPanel(null);
                if (preview && n > 2) router.push("/checkout");
                else navigate(n);
              }
            }}
          >
            <p className="notice">
              На маленьком экране одна страница издания может занимать несколько
              экранов.
            </p>
            <label>
              Номер от 1 до 56
              <input
                aria-label="Номер страницы"
                type="number"
                min="1"
                max="56"
                required
                value={jump}
                onChange={(e) => setJump(e.target.value)}
              />
            </label>
            <button className="primary">Перейти</button>
            {previous && (
              <button
                type="button"
                className="textButton"
                onClick={() => {
                  setPanel(null);
                  navigate(previous.pdfPage, previous);
                }}
              >
                Вернуться к предыдущему месту · стр. {previous.pdfPage}
              </button>
            )}
          </form>
        )}
      </dialog>
      {conflict && (
        <div
          className={styles.conflict}
          role="alertdialog"
          aria-label="Выберите место чтения"
        >
          <h2>Где продолжить?</h2>
          <p>На другом устройстве сохранено другое место.</p>
          <button
            className="secondary"
            onClick={() => {
              revision.current = conflict.revision;
              conflicted.current = false;
              setConflict(null);
              dirty.current = true;
              void save();
            }}
          >
            Здесь · стр. {number}
          </button>
          <button
            className="primary"
            onClick={() => {
              revision.current = conflict.revision;
              conflicted.current = false;
              setConflict(null);
              void load(conflict.pdfPage, conflict);
            }}
          >
            На другом устройстве · стр. {conflict.pdfPage}
          </button>
        </div>
      )}
      {hidden && !preview && (
        <div className={styles.privacy}>
          <span>Чтение приостановлено</span>
        </div>
      )}
    </div>
  );
}
