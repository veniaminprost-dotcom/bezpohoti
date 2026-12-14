"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, Me } from "@/lib/client";
import styles from "./Account.module.css";
export default function Account({ checkout = false }: { checkout?: boolean }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null),
    [email, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [challenge, setChallenge] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [seconds, setSeconds] = useState(0),
    [order, setOrder] = useState<string | null>(null),
    [agreed, setAgreed] = useState(false);
  useEffect(() => {
    api<Me>("me")
      .then(setMe)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!seconds) return;
    const t = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  async function requestCode() {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ challenge: string }>("auth/request-code", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setChallenge(data.challenge);
      setSeconds(60);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    setBusy(true);
    setError("");
    try {
      await api("auth/verify-code", {
        method: "POST",
        body: JSON.stringify({ challenge, code }),
      });
      const user = await api<Me>("me");
      setMe(user);
      if (!checkout) router.push(user.access ? "/read" : "/checkout");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function buy() {
    setBusy(true);
    setError("");
    try {
      const o = await api<{ id: string; url: string; mock: boolean }>(
        "orders",
        { method: "POST", body: "{}" },
        me?.csrf,
      );
      if (o.mock) setOrder(o.id);
      else if (o.url) location.href = o.url;
      else router.push(`/payment/return?order=${o.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function simulate(action: string) {
    setBusy(true);
    setError("");
    try {
      await api(
        "demo/payment",
        { method: "POST", body: JSON.stringify({ orderId: order, action }) },
        me?.csrf,
      );
      router.push(`/payment/return?order=${order}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <header className={styles.header}>
        <Link href="/">
          Без похоти <span> / Марк Тикоцкий</span>
        </Link>
        <Link href="/help">Помощь</Link>
      </header>
      {me?.demo && <div className="demo">Демо · деньги не списываются</div>}
      <main className={styles.layout}>
        <aside className={styles.aside}>
          <img
            src="/art/cover-480.webp"
            width="160"
            height="240"
            alt="Обложка книги"
          />
          <p className="eyebrow">ЛИЧНАЯ БИБЛИОТЕКА</p>
          <h2>
            Одна книга.
            <br />В вашем ритме.
          </h2>
          <p>
            Читайте на телефоне и компьютере.
            <br />
            Возвращайтесь к своему месту.
          </p>
          <span>21 глава · 56 страниц</span>
        </aside>
        <section className={styles.form}>
          <p className="eyebrow">
            {checkout ? "ДОСТУП К КНИГЕ" : "С ВОЗВРАЩЕНИЕМ"}
          </p>
          <h1>
            {order
              ? "Проверим покупку"
              : checkout
                ? "Продолжим историю"
                : "Войти в книгу"}
          </h1>
          {checkout && (
            <div className={styles.total}>
              <span>
                «Без похоти»<small>Чтение на сайте · один платёж</small>
              </span>
              <strong>490 ₽</strong>
            </div>
          )}
          {me?.access ? (
            <>
              <p>Книга уже доступна на вашем аккаунте.</p>
              <Link className="primary" href="/read">
                Продолжить чтение
              </Link>
            </>
          ) : order ? (
            <>
              <p className="notice">
                Это локальный симулятор оплаты. Выберите результат для проверки
                сценария.
              </p>
              <div className={styles.actions}>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => simulate("success")}
                >
                  Успешная тестовая оплата
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => simulate("cancel")}
                >
                  Отмена / отказ
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => simulate("pending")}
                >
                  Отложенное подтверждение
                </button>
              </div>
            </>
          ) : !me?.userId ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (challenge) void verify();
                else void requestCode();
              }}
            >
              <p className="notice">
                {challenge
                  ? `Введите шестизначный код, отправленный на ${email}.`
                  : "Введите почту. Мы пришлём одноразовый код — пароль не нужен."}
              </p>
              {!challenge ? (
                <label>
                  Электронная почта
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
              ) : (
                <>
                  <label>
                    Код из письма
                    <input
                      className={styles.code}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) =>
                        setCode(e.target.value.replace(/\D/g, ""))
                      }
                      autoFocus
                    />
                  </label>
                  <div className={styles.inline}>
                    <button
                      className="textButton"
                      type="button"
                      onClick={() => {
                        setChallenge("");
                        setCode("");
                      }}
                    >
                      Изменить адрес
                    </button>
                    <button
                      className="textButton"
                      type="button"
                      disabled={seconds > 0 || busy}
                      onClick={requestCode}
                    >
                      {seconds
                        ? `Повторить через ${seconds} с`
                        : "Отправить ещё раз"}
                    </button>
                  </div>
                  {me?.mock && (
                    <p className="notice">
                      Локальная почта:{" "}
                      <a
                        href="http://localhost:8025"
                        target="_blank"
                        rel="noreferrer"
                      >
                        открыть Mailpit
                      </a>
                      . Если Mailpit не запущен, используйте команду из README
                      для просмотра демонстрационного письма.
                    </p>
                  )}
                </>
              )}
              <button className="primary" disabled={busy}>
                {busy
                  ? "Подождите…"
                  : challenge
                    ? "Подтвердить почту"
                    : "Получить код"}
              </button>
              <p className={styles.privacy}>
                Почта нужна для входа и восстановления доступа.
                <br />
                <Link href="/privacy">Как мы обрабатываем данные</Link>
              </p>
            </form>
          ) : (
            <>
              <p className="notice">Вы вошли как {me.email}</p>
              <label className={styles.consent}>
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <span>
                  Я ознакомился с <Link href="/offer">офертой</Link> и{" "}
                  <Link href="/privacy">политикой конфиденциальности</Link>.
                  Сейчас это демонстрация.
                </span>
              </label>
              <button
                className="primary"
                disabled={busy || !agreed}
                onClick={buy}
              >
                {busy ? "Готовим заказ…" : "Перейти к оплате · 490 ₽"}
              </button>
              <p className={styles.privacy}>
                Разовая покупка. Файл для скачивания не предоставляется.
              </p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Link className={styles.back} href="/preview">
            Вернуться к предисловию
          </Link>
        </section>
      </main>
    </>
  );
}
export function PaymentReturn() {
  const [status, setStatus] = useState("pending"),
    [error, setError] = useState(""),
    [id, setId] = useState(""),
    [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    const order = new URLSearchParams(location.search).get("order");
    if (!order) {
      setError("Номер заказа не указан");
      return;
    }
    setId(order);
    api<Me>("me")
      .then(setMe)
      .catch(() => {});
    let canceled = false,
      t: ReturnType<typeof setTimeout>;
    let count = 0;
    const check = async () => {
      try {
        const o = await api<{ status: string }>(`orders/${order}`);
        if (canceled) return;
        setStatus(o.status);
        if (o.status === "pending" && count++ < 8)
          t = setTimeout(check, Math.min(1000 * 2 ** count, 15000));
      } catch (e) {
        setError((e as Error).message);
      }
    };
    void check();
    return () => {
      canceled = true;
      clearTimeout(t);
    };
  }, []);
  return (
    <main className="simple">
      <Link href="/">Без похоти</Link>
      <p className="demo">Демо · деньги не списываются</p>
      <h1>
        {status === "succeeded"
          ? "Книга открыта"
          : status === "canceled"
            ? "Оплата отменена"
            : status === "refunded"
              ? "Возврат подтверждён"
              : "Проверяем оплату"}
      </h1>
      <p>
        {status === "succeeded"
          ? "Можно начать первую главу или вернуться к сохранённому месту."
          : status === "canceled"
            ? "Деньги не списаны. Вы можете вернуться к оформлению."
            : status === "refunded"
              ? "Доступ по этой покупке закрыт."
              : "Подтверждение может прийти чуть позже. Не оплачивайте повторно: заказ уже сохранён."}
      </p>
      {error && <p className="error">{error}</p>}
      {status === "succeeded" ? (
        <Link className="primary" href="/read">
          Читать книгу
        </Link>
      ) : status === "canceled" ? (
        <Link className="primary" href="/checkout">
          К оформлению
        </Link>
      ) : (
        <button className="secondary" onClick={() => location.reload()}>
          Проверить ещё раз
        </button>
      )}
      {me?.mock && id && status === "pending" && (
        <button
          className="primary"
          onClick={async () => {
            await api(
              "demo/payment",
              {
                method: "POST",
                body: JSON.stringify({ orderId: id, action: "success" }),
              },
              me.csrf,
            );
            location.reload();
          }}
        >
          Подтвердить в симуляторе
        </button>
      )}
      <nav>
        <Link href="/login">Войти снова</Link>
        <Link href="/help">Помощь</Link>
      </nav>
    </main>
  );
}
