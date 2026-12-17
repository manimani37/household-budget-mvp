"use client";
import { useState, useEffect, useRef, ReactNode } from "react";
import {
  House,
  Wallet,
  Plus,
  Refrigerator,
  BookOpen,
  Settings,
  ShoppingBasket,
  ScanLine,
  ArrowUpRight,
  ArrowDownLeft,
  Carrot,
  CookingPot,
  NotebookPen,
  Undo2,
  X,
} from "lucide-react";
import { App, Dialog, Commit, Data, Screen } from "@/ui/common";
import {
  LocalStorageHouseholdRepository,
  OLD_KEY,
  STORAGE_KEY,
} from "@/lib/repository";
import { todayIso } from "@/lib/date";
import { reflect } from "@/lib/analysis";
import { syncShopping } from "@/lib/recipes";
import { Home } from "@/ui/home";
import { Entry } from "@/ui/entry";
import { Books } from "@/ui/books";
import { Pantry, Shopping } from "@/ui/stock";
import { Cook, RecipeEditor, Recipes } from "@/ui/recipes";
import { Preferences, download } from "@/ui/settings";
const nav = [
  ["ホーム", House],
  ["家計簿", Wallet],
  ["登録", Plus],
  ["冷蔵庫", Refrigerator],
  ["レシピ帳", BookOpen],
] as const;
const actions = [
  ["レシート撮影", ScanLine, <Entry mode="receipt" />],
  ["支出登録", ArrowUpRight, <Entry mode="expense" />],
  ["収入登録", ArrowDownLeft, <Entry mode="income" />],
  ["食材登録", Carrot, <Entry mode="stock" />],
  ["料理を作った", CookingPot, <Cook />],
  ["レシピ追加", NotebookPen, <RecipeEditor />],
] as const;
export default function Page() {
  const [repo] = useState(() => new LocalStorageHouseholdRepository());
  const [data, set] = useState<Data>();
  const [screen, setScreen] = useState<Screen>("ホーム");
  const [focus, setFocus] = useState("");
  const [dialog, modal] = useState<{ title: string; content: ReactNode }>();
  const [note, notify] = useState<{
    message: string;
    undo?: Data;
    error?: boolean;
  }>();
  const [fatal, block] = useState(false);
  const [today, day] = useState("");
  const latest = useRef<Data | undefined>(undefined);
  function fail(error: unknown) {
    notify({
      message:
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : "保存できません。空き容量とブラウザの保存設定をご確認ください。",
      error: true,
    });
  }
  function load() {
    try {
      const original = repo.load();
      let next = original;
      try {
        next = syncShopping(reflect(original));
        if (
          JSON.stringify(next) !== JSON.stringify(original) ||
          (!localStorage.getItem(STORAGE_KEY) && localStorage.getItem(OLD_KEY))
        )
          repo.save(next);
      } catch (e) {
        next = original;
        fail(e);
      }
      latest.current = next;
      set(next);
      day(todayIso());
      block(false);
    } catch {
      block(true);
    }
  }
  useEffect(() => {
    load();
    const timer = setInterval(() => day(todayIso()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!note || note.error) return;
    const t = setTimeout(() => notify(undefined), 7500);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    if (data) document.documentElement.dataset.theme = data.theme;
  }, [data?.theme]);
  useEffect(() => {
    if (data && today) {
      const next = reflect(data, today);
      if (next !== data) commit(next, "固定費を反映しました", true);
    }
  }, [today]);
  const close = () => {
    modal(undefined);
    notify(undefined);
  };
  function open(title: string, content: ReactNode) {
    notify(undefined);
    modal({ title, content });
  }
  function go(name: Screen, filter = "") {
    close();
    setScreen(name);
    setFocus(filter);
    window.scrollTo(0, 0);
  }
  const commit: Commit = (next, message = "保存しました", stay = false) => {
    if (!data || latest.current !== data) return false;
    try {
      const updated = typeof next === "function" ? next() : next;
      const saved = syncShopping(updated);
      repo.save(saved);
      latest.current = saved;
      set(saved);
      if (!stay) modal(undefined);
      notify({ message, undo: data });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  if (fatal)
    return (
      <main>
        <section>
          <h2>保存データを読み込めません</h2>
          <p>
            元のデータは変更していません。ブラウザの保存設定を確認してください。
          </p>
          <button onClick={load}>再読み込み</button>
          <button
            onClick={() => {
              try {
                download(
                  "復旧用.json",
                  localStorage.getItem(STORAGE_KEY) ??
                    localStorage.getItem(OLD_KEY) ??
                    "",
                  "application/json",
                );
              } catch {
                alert("ブラウザの保存領域にアクセスできません");
              }
            }}
          >
            元データを退避
          </button>
        </section>
      </main>
    );
  if (!data) return <main className="empty">家計簿を読み込んでいます…</main>;
  const notice = note && (
    <aside role="status" className={note.error ? "error" : ""}>
      {note.message}
      {note.undo && (
        <button
          onClick={() => {
            if (commit(note.undo!, "元に戻しました", true))
              notify({ message: "元に戻しました" });
          }}
        >
          <Undo2 />
          元に戻す
        </button>
      )}
      <button aria-label="通知を閉じる" onClick={() => notify(undefined)}>
        <X />
      </button>
    </aside>
  );
  const menu = (
    <div className="menu">
      {actions.map(([title, Icon, view]) => (
        <button key={title} onClick={() => open(title, view)}>
          <Icon />
          {title}
        </button>
      ))}
    </div>
  );
  const views = {
    ホーム: <Home />,
    家計簿: <Books />,
    レシピ帳: <Recipes key={focus} />,
    冷蔵庫: <Pantry />,
    設定: <Preferences />,
    買い物リスト: <Shopping />,
  };
  return (
    <App.Provider value={{ data, commit, fail, open, close, go, focus }}>
      <div className="app" data-screen={screen}>
        <header className="top">
          <div className="row">
            <button className="brand" onClick={() => go("ホーム")}>
              <img src="/icon-192.png" alt="" width="38" height="38" />
              使い切り家計簿
            </button>
            <div className="actions">
              <button
                aria-label="買い物リスト"
                onClick={() => go("買い物リスト")}
              >
                <ShoppingBasket />
                {data.shopping.some((s) => s.amount > 0) && (
                  <i className="dot" />
                )}
              </button>
              <button aria-label="設定" onClick={() => go("設定")}>
                <Settings />
              </button>
            </div>
          </div>
        </header>
        <main>
          {screen !== "ホーム" && <h1>{screen}</h1>}
          {views[screen]}
        </main>
        <nav aria-label="メイン">
          <div>
            {nav.map(([name, Icon]) => (
              <button
                key={name}
                aria-current={screen === name ? "page" : undefined}
                onClick={() =>
                  name === "登録" ? open("登録する", menu) : go(name)
                }
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
        </nav>
        {dialog ? (
          <Dialog key={dialog.title} title={dialog.title} notice={notice}>
            {dialog.content}
          </Dialog>
        ) : (
          notice
        )}
      </div>
    </App.Provider>
  );
}
