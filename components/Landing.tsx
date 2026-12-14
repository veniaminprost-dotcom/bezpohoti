"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Art from "./Art";
import { api, Me } from "@/lib/client";
import styles from "./Landing.module.css";
type Toc = { number: number; title: string; startPage: number }[];
export default function Landing() {
  const [intro, setIntro] = useState(false),
    [breaking, setBreaking] = useState(false),
    [me, setMe] = useState<Me | null>(null),
    [toc, setToc] = useState<Toc>([]);
  const previous = useRef<{ x: number; y: number } | null>(null),
    distance = useRef(0),
    closing = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setBreaking(true);
    localStorage.setItem("introSeen", "realistic-v2");
    setTimeout(
      () => {
        setIntro(false);
        setBreaking(false);
        closing.current = false;
        heading.current?.focus({ preventScroll: true });
      },
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1100,
    );
  };
  useEffect(() => {
    api<Me>("me")
      .then((m) => {
        setMe(m);
        if (
          !m.access &&
          localStorage.getItem("introSeen") !== "realistic-v2" &&
          !matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          setIntro(true);
      })
      .catch(() => {});
    api<Toc>("book/toc")
      .then(setToc)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!intro) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "Tab") {
        const buttons = Array.from(
          document.querySelectorAll<HTMLButtonElement>("[role=dialog] button"),
        );
        const first = buttons[0],
          last = buttons.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  return (
    <>
      <header className={styles.header} inert={intro}>
        <Link href="/" className={styles.brand}>
          МАРК ТИКОЦКИЙ <span> / </span> БЕЗ ПОХОТИ
        </Link>
        <Link href={me?.access ? "/read" : "/login"}>
          {me?.access ? "Продолжить чтение" : "Уже купили? Войти"}
        </Link>
      </header>
      <main inert={intro}>
        <section className={styles.hero}>
          <div className={styles.bookStage}>
            <div className={styles.halo} />
            <Art name="cover" className={styles.cover} priority />
            <span className={styles.caption}>АВТОРСКОЕ ИЗДАНИЕ · 2024</span>
          </div>
          <div className={styles.pitch}>
            <p className="eyebrow">АВТОБИОГРАФИЧЕСКАЯ ПОВЕСТЬ</p>
            <h1 ref={heading} tabIndex={-1}>
              Без
              <br />
              <em>похоти</em>
              <span className={styles.period}>.</span>
            </h1>
            <p className={styles.author}>Марк Тикоцкий</p>
            <blockquote>
              «Мне долго казалось, что стоит кому-нибудь узнать обо мне всю
              правду, и со мной больше не захотят иметь дела».
            </blockquote>
            <p className={styles.source}>ИЗ ПРЕДИСЛОВИЯ АВТОРА</p>
            <Link className="primary" href={me?.access ? "/read" : "/preview"}>
              {me?.access
                ? "Продолжить чтение"
                : "Читать предисловие бесплатно"}
            </Link>
            <p className={styles.price}>
              Вся книга — <strong>490 ₽</strong>{" "}
              <span>· один платёж · чтение на сайте</span>
            </p>
            <p className={styles.meta}>
              21 глава <i /> 56 страниц в авторском макете
            </p>
          </div>
        </section>
        <section className={styles.contents} id="contents">
          <div>
            <p className="eyebrow">ВНУТРИ КНИГИ</p>
            <h2>
              От первой главы
              <br />
              до возвращения домой.
            </h2>
            <p>
              Откровенная автобиографическая повесть.
              <br />
              Для взрослого читателя, 18+.
            </p>
          </div>
          <div className={styles.chapterList}>
            {toc.map((t) => (
              <Link
                key={t.number}
                href={
                  t.number === 0
                    ? "/preview"
                    : me?.access
                      ? `/read?page=${t.startPage}`
                      : "/checkout"
                }
              >
                <span>
                  {t.number === 0
                    ? "—"
                    : t.number === 22
                      ? "＋"
                      : String(t.number).padStart(2, "0")}
                </span>
                <span>{t.title}</span>
                <small>{t.startPage}</small>
              </Link>
            ))}
          </div>
        </section>
        <section className={styles.help}>
          <p className="eyebrow">ПЕРЕД ЧТЕНИЕМ</p>
          <h2>Книга остаётся с вами.</h2>
          {[
            [
              "Как читать после покупки?",
              "Войдите по коду из письма. Книга откроется в браузере, а ваше место сохранится. Файл для скачивания не предоставляется.",
            ],
            [
              "Можно ли сменить устройство?",
              "Да. Войдите с тем же адресом почты на телефоне или компьютере. Если позиции чтения различаются, вы сможете выбрать нужную.",
            ],
            [
              "Как устроена оплата?",
              "Разовый платёж — 490 ₽. Сейчас работает демонстрационный режим: деньги не списываются.",
            ],
            [
              "Есть вопрос о доступе или возврате?",
              "Посмотрите раздел помощи. До начала реальных продаж владелец заполнит контакты и условия возврата.",
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className={styles.footer} inert={intro}>
        <span>Марк Тикоцкий · 2024</span>
        <nav>
          <Link href="/help">Помощь</Link>
          <Link href="/offer">Оферта</Link>
          <Link href="/privacy">Конфиденциальность</Link>
          <Link href="/contacts">Контакты</Link>
        </nav>
        <button
          className="textButton"
          onClick={() => {
            setIntro(true);
            previous.current = null;
            distance.current = 0;
          }}
        >
          Повторить вступление
        </button>
      </footer>
      {intro && (
        <div
          className={`${styles.intro} ${breaking ? styles.breaking : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label="Вступление"
        >
          <header>
            <span>Марк Тикоцкий · Без похоти</span>
            <button onClick={close} autoFocus>
              Пропустить
            </button>
          </header>
          <div className={styles.introArt}>
            {[styles.leftHand, styles.rightHand].map((side, index) => (
              <div className={side} key={side} aria-hidden={index === 1}>
                <img
                  src="/art/hands-realistic-v2-960.webp"
                  srcSet="/art/hands-realistic-v2-480.webp 480w, /art/hands-realistic-v2-960.webp 960w, /art/hands-realistic-v2-1536.webp 1536w"
                  sizes="(max-width: 800px) 88vw, 720px"
                  width={1536}
                  height={1024}
                  alt={
                    index === 0
                      ? "Руки, связанные цельной плетёной верёвкой"
                      : ""
                  }
                  loading="eager"
                  fetchPriority="high"
                  draggable={false}
                />
              </div>
            ))}
            <svg
              className={styles.frays}
              viewBox="0 0 1536 1024"
              aria-hidden="true"
            >
              {[styles.leftFibers, styles.rightFibers].map((side, index) => (
                <g
                  className={side}
                  key={side}
                  fill="none"
                  strokeLinecap="round"
                >
                  {Array.from({ length: 16 }, (_, i) => (
                    <path
                      key={i}
                      stroke={["#d9b777", "#ab793f", "#f3db9f"][i % 3]}
                      strokeWidth={1 + (i % 3) * 0.65}
                      d={`M768 ${600 + i * 2} Q${768 + (index ? -1 : 1) * 16} ${591 + i * 3} ${768 + (index ? -1 : 1) * (26 + (i % 5) * 4)} ${585 + i * 4}`}
                    />
                  ))}
                </g>
              ))}
            </svg>
            <button
              className={styles.gesture}
              aria-label="Разорвать верёвку и открыть книгу"
              onClick={close}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                previous.current = { x: e.clientX, y: e.clientY };
                distance.current = 0;
              }}
              onPointerMove={(e) => {
                const p = previous.current;
                previous.current = { x: e.clientX, y: e.clientY };
                if (p) {
                  distance.current += Math.hypot(
                    e.clientX - p.x,
                    e.clientY - p.y,
                  );
                  if (distance.current > 45) close();
                }
              }}
              onPointerCancel={() => {
                previous.current = null;
                distance.current = 0;
              }}
              onPointerLeave={() => {
                previous.current = null;
                distance.current = 0;
              }}
            />
          </div>
          <div className={styles.introCopy}>
            <p className="eyebrow">ИНОГДА ПУТЬ НАЧИНАЕТСЯ С ОДНОГО ДВИЖЕНИЯ</p>
            <h2>Разорви узы</h2>
            <p>Проведи по верёвке</p>
            <button className="primary" onClick={close}>
              Открыть книгу
            </button>
          </div>
          <span className={styles.introFoot}>
            ПОВЕСТЬ О ТОМ, ЧТО МЫ БЕРЁМ С СОБОЙ
          </span>
        </div>
      )}
    </>
  );
}
