import { useMemo } from "react";
import {
  ChevronRight,
  ChefHat,
  Refrigerator,
  ScanLine,
  Plus,
  Carrot,
} from "lucide-react";
import { Head, Stats, Bar, useApp, yen, Expiry, Empty } from "./common";
import { Entry } from "./entry";
import { RecordRow } from "./books";
import { RecipeCard } from "./recipes";
import { report } from "@/lib/analysis";
import { recommend } from "@/lib/recipes";
import { getExpiringIngredients } from "@/lib/calculations";
import { currentMonthKey } from "@/lib/date";
import { fmt, quantity } from "@/lib/units";
import { storageLocationLabels } from "@/types/domain";
import { usable } from "@/lib/cooking";
export function Home() {
  const { data, go, open } = useApp();
  const now = new Date();
  const r = report(data, currentMonthKey());
  const budget = data.budgets["食費"];
  const remaining = budget - r.food;
  const days =
    new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() -
    now.getDate() +
    1;
  const expiring = getExpiringIngredients(data.ingredients);
  const suggestions = useMemo(() => recommend(data).slice(0, 3), [data]);
  const recent = data.transactions
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
  return (
    <div className="dashboard">
      <div className="row greeting">
        <h1>ホーム</h1>
        <small>
          {now.toLocaleDateString("ja-JP", {
            month: "long",
            day: "numeric",
            weekday: "short",
          })}
        </small>
      </div>
      <div className="overview">
        <section className="money">
          <button className="row fill" onClick={() => go("家計簿")}>
            <span>{now.getMonth() + 1}月の収支</span>
            <ChevronRight />
          </button>
          <div
            className={
              Math.max(r.income, r.expense) >= 100000 ? "wide-money" : ""
            }
          >
            <div className="balance">{yen(r.balance)}</div>
            <div className="two figures">
              <div>
                <small>収入</small>
                <b>{yen(r.income)}</b>
              </div>
              <div>
                <small>支出</small>
                <b>{yen(r.expense)}</b>
              </div>
            </div>
          </div>
        </section>
        <section className="budget">
          <Head title="今月の食費">
            <button
              className="link"
              onClick={() =>
                go(budget ? "家計簿" : "設定", budget ? "report" : "")
              }
            >
              {budget ? "詳細" : "予算を設定"}
              <ChevronRight size={16} />
            </button>
          </Head>
          <div className="row">
            <span>
              {budget ? (remaining < 0 ? "超過" : "残り") : "支出"}{" "}
              <strong className={remaining < 0 ? "danger" : ""}>
                {yen(budget ? Math.abs(remaining) : r.food)}
              </strong>
            </span>
            <b>
              {budget
                ? Math.round((100 * r.food) / budget) + "%"
                : "予算未設定"}
            </b>
          </div>
          <Bar total={budget} n={r.food} />
          <small>
            {budget
              ? "1日 " +
                yen(Math.max(0, Math.floor(remaining / days))) +
                " まで　·　予算 " +
                yen(budget)
              : "食費予算を決めると、1日あたりの目安が分かります。"}
          </small>
        </section>
      </div>
      <section className="soon">
        <Head title="早めに使いたい食材">
          <button className="link" onClick={() => go("冷蔵庫")}>
            冷蔵庫
            <ChevronRight size={16} />
          </button>
        </Head>
        {expiring.slice(0, 3).map((i) => (
          <div key={i.id} className="row line">
            <div className="grow">
              <b>{i.name}</b>
              <small>
                {fmt(quantity(i.quantity))}
                {i.unit} · {storageLocationLabels[i.storageLocation]}
              </small>
            </div>
            <Expiry i={i} />
            <button
              className="icon"
              aria-label={i.name + "を使う料理"}
              onClick={() =>
                usable(i) ? go("レシピ帳", i.name) : go("冷蔵庫")
              }
            >
              {usable(i) ? <ChefHat /> : <Refrigerator />}
            </button>
          </div>
        ))}
        {!expiring.length &&
          (data.ingredients.some((i) => i.status === "active") ? (
            <Empty>5日以内に期限を迎える食材はありません</Empty>
          ) : (
            <div className="welcome">
              <Carrot />
              <p>
                お買い物を記録すると、
                <br />
                ここで食材の期限を確認できます。
              </p>
              <div className="two">
                <button
                  className="primary"
                  onClick={() => open("レシート撮影", <Entry mode="receipt" />)}
                >
                  <ScanLine />
                  レシート撮影
                </button>
                <button
                  className="soft"
                  onClick={() => open("食材登録", <Entry mode="stock" />)}
                >
                  <Plus />
                  食材を追加
                </button>
              </div>
            </div>
          ))}
      </section>
      <div className="today">
        <Head title="今日のおすすめ料理">
          <button className="link" onClick={() => go("レシピ帳")}>
            レシピ帳
            <ChevronRight size={16} />
          </button>
        </Head>
        <div className="cards">
          {suggestions.map((item) => (
            <RecipeCard key={item.recipe.id} item={item} />
          ))}
        </div>
      </div>
      <section>
        <Head title="今月の自炊実績">
          <button className="link" onClick={() => go("家計簿", "report")}>
            レポート
            <ChevronRight size={16} />
          </button>
        </Head>
        <Stats
          rows={[
            ["自炊回数", r.dishes.length + "回"],
            ["平均原価 / 人", yen(r.average)],
            ["推定節約額", yen(r.saved)],
            ["食品廃棄額", yen(r.waste)],
          ]}
        />
      </section>
      <section>
        <Head title="最近の記録">
          <button className="link" onClick={() => go("家計簿")}>
            すべて
            <ChevronRight size={16} />
          </button>
        </Head>
        {recent.map((t) => (
          <RecordRow key={t.id} t={t} />
        ))}
        {!recent.length && <Empty>登録した収入や支出がここに並びます</Empty>}
      </section>
    </div>
  );
}
