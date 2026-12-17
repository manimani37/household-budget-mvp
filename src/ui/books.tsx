import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import {
  Transaction,
  RecurringExpense,
  expenseCategories,
  paymentMethodLabels,
  recurringExpenseFrequencyLabels,
} from "@/types/domain";
import {
  Head,
  Empty,
  Form,
  Field,
  Select,
  Tabs,
  Check,
  Stats,
  Bar,
  useApp,
  yen,
} from "./common";
import { Entry } from "./entry";
import { todayIso, toIsoDate } from "@/lib/date";
import {
  getNextRecurringPaymentDate,
  getRecurringMonthlySummary,
} from "@/lib/calculations";
import { createId } from "@/lib/repository";
import {
  report,
  monthShift,
  sum,
  summarize,
  reflect,
  outstanding,
  pending,
} from "@/lib/analysis";
export function RecordRow({ t }: { t: Transaction }) {
  const { open } = useApp();
  return (
    <button
      className="record"
      onClick={() => open("記録の編集", <Entry mode={t.type} edit={t} />)}
    >
      <span className={t.type === "income" ? "badge green" : "badge"}>
        {t.type === "income" ? <ArrowDownLeft /> : <ArrowUpRight />}
      </span>
      <span className="grow">
        <b>{t.store || t.memo || t.category}</b>
        <small>
          {t.date.slice(5).replace("-", "/")} · {t.category} ·{" "}
          {paymentMethodLabels[t.paymentMethod]}
        </small>
      </span>
      <strong className={t.type === "income" ? "green" : ""}>
        {pending(t) ? "予定 " : t.type === "income" ? "+" : "−"}
        {yen(t.amount)}
      </strong>
    </button>
  );
}
function FixedForm({
  existing,
  month,
}: {
  existing?: RecurringExpense;
  month: string;
}) {
  const { data, commit } = useApp();
  const [x, set] = useState<RecurringExpense>(
    () =>
      existing ?? {
        id: createId("fixed"),
        name: "",
        category: "家賃",
        paymentMethod: "credit_card",
        amount: 0,
        memo: "",
        frequency: "monthly",
        paymentDay: 1,
        paymentMonth: 1,
        status: "active",
        reflectedMonthKeys: [],
        automatic: true,
        start: month + "-01",
        createdAt: new Date().toISOString(),
        updatedAt: "",
      },
  );
  const patch = (v: Partial<RecurringExpense>) => set({ ...x, ...v });
  function save() {
    if (!x.name.trim() || x.amount <= 0)
      throw Error("名称と金額を入力してください");
    const r = { ...x, updatedAt: new Date().toISOString() };
    const updated = {
      ...data,
      recurringExpenses: [
        r,
        ...data.recurringExpenses.filter((i) => x.id !== i.id),
      ],
    };
    commit(() => reflect(updated), "固定費を保存しました");
  }
  return (
    <Form save={save}>
      <Field
        label="名称"
        required
        value={x.name}
        on={(name) => patch({ name })}
      />
      <div className="two">
        <Field
          label="金額（円）"
          required
          value={x.amount || ""}
          type="number"
          min="1"
          on={(s) => patch({ amount: +s })}
        />
        <Select
          label="カテゴリ"
          options={[
            ...new Set([
              "通信費",
              "サブスク",
              "交通費",
              "保険",
              "家賃",
              "光熱費",
              "教育",
              ...expenseCategories,
              x.category,
            ]),
          ]}
          value={x.category}
          on={(category) => patch({ category })}
        />
      </div>
      <Select
        label="決済方法"
        value={x.paymentMethod}
        options={paymentMethodLabels}
        on={(paymentMethod) => patch({ paymentMethod })}
      />
      <Select
        label="周期"
        value={x.frequency}
        options={recurringExpenseFrequencyLabels}
        on={(frequency) => patch({ frequency, paymentDay: 1 })}
      />
      {x.frequency === "yearly" && (
        <Field
          type="number"
          label="支払月"
          min="1"
          max="12"
          required
          value={x.paymentMonth || ""}
          on={(v) => patch({ paymentMonth: +v })}
        />
      )}
      {x.frequency === "weekly" ? (
        <Select
          label="曜日"
          options={Object.fromEntries(
            [..."日月火水木金土"].map((day, j) => [String(j), day + "曜日"]),
          )}
          value={String(x.paymentDay)}
          on={(v) => patch({ paymentDay: +v })}
        />
      ) : (
        <Field
          label="支払日"
          value={x.paymentDay || ""}
          type="number"
          required
          min="1"
          max="31"
          on={(s) => patch({ paymentDay: +s })}
        />
      )}
      <Check
        label="支払日が来たら自動で反映"
        value={x.automatic}
        on={(automatic) =>
          patch({ automatic, start: x.start || month + "-01" })
        }
      />
      {x.automatic && (
        <Field
          label="反映開始日"
          required
          type="date"
          min="1900-01-01"
          value={x.start ?? ""}
          on={(start) => patch({ start })}
        />
      )}
      <Check
        label="一時停止"
        value={x.status === "paused"}
        on={(paused) =>
          patch({
            status: paused ? "paused" : "active",
            start: !paused && x.automatic ? todayIso() : x.start,
          })
        }
      />
      <Field label="メモ" value={x.memo} on={(memo) => patch({ memo })} />
      {existing && (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (
              confirm("固定費の設定を削除しますか？ 記録済みの支出は残ります。")
            )
              commit(
                {
                  ...data,
                  recurringExpenses: data.recurringExpenses.filter(
                    (r) => r.id !== x.id,
                  ),
                },
                "固定費を削除しました",
              );
          }}
        >
          固定費を削除
        </button>
      )}
    </Form>
  );
}
function Fixed({ month }: { month: string }) {
  const { data, commit, open } = useApp();
  const summary = getRecurringMonthlySummary(data.recurringExpenses, month);
  return (
    <section>
      <Head title="固定費">
        <button
          className="soft"
          onClick={() => open("固定費を追加", <FixedForm month={month} />)}
        >
          <Plus />
          追加
        </button>
      </Head>
      <p>
        月の予定総額　{yen(summary.total)} · {summary.occurrenceCount}回
      </p>
      {!data.recurringExpenses.length && (
        <Empty>家賃やサブスクを毎月、毎週、毎年の周期で管理できます。</Empty>
      )}
      {data.recurringExpenses.map((r) => {
        const dates = outstanding(r, month);
        return (
          <article key={r.id}>
            <div className="row">
              <b>{r.name}</b>
              <strong>{yen(r.amount)}</strong>
            </div>
            <small>
              {r.category} · {recurringExpenseFrequencyLabels[r.frequency]} ·{" "}
              {r.status === "paused"
                ? "停止中"
                : (r.automatic ? "自動" : "手動") +
                  " · 次回 " +
                  getNextRecurringPaymentDate(r)}
            </small>
            <small>{r.memo}</small>
            <div className="row">
              <button
                className="link"
                onClick={() =>
                  open("固定費を編集", <FixedForm existing={r} month={month} />)
                }
              >
                編集・停止
              </button>
              {!!dates.length && (
                <button
                  className="soft"
                  onClick={() => {
                    if (
                      confirm(
                        month +
                          " の未反映分 " +
                          dates.length +
                          "回を登録しますか？",
                      )
                    )
                      commit(
                        () => reflect(data, todayIso(), r.id, month),
                        "固定費を反映しました",
                      );
                  }}
                >
                  未反映 {dates.length}回を登録
                </button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
function Calendar({
  month,
  pick,
}: {
  month: string;
  pick: (day: string) => void;
}) {
  const { data } = useApp();
  const date = new Date(month + "-01T12:00:00"),
    end = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return (
    <section>
      <Head title="支出カレンダー" />
      <div className="calendar">
        {[..."日月火水木金土"].map((x) => (
          <small key={x}>{x}</small>
        ))}
        {Array.from({ length: end }, (_, j) => {
          const day = month + "-" + String(j + 1).padStart(2, "0");
          const n = summarize(
            data.transactions.filter((t) => t.date === day),
          ).expense;
          return (
            <button
              key={day}
              style={{ gridColumnStart: j ? undefined : date.getDay() + 1 }}
              onClick={() => pick(day)}
              className={day === todayIso() ? "today" : ""}
            >
              <b>{j + 1}</b>
              <small>{n > 9999 ? fmtMan(n) : n || "—"}</small>
            </button>
          );
        })}
      </div>
      <small>単位は円。日付をタップして明細を確認</small>
    </section>
  );
}
function fmtMan(n: number) {
  return +(n / 10000).toFixed(1) + "万";
}
const palette = [
  "#427cbb",
  "#5aa489",
  "#edaa61",
  "#c47771",
  "#8b88c7",
  "#85b4c3",
  "#cc9761",
  "#729448",
];
function Analysis({ month }: { month: string }) {
  const { data } = useApp();
  const r = report(data, month);
  const last = report(data, monthShift(month, -1));
  const months = Array.from({ length: 6 }, (_, j) => {
    const m = monthShift(month, j - 5);
    return {
      m,
      ...summarize(data.transactions.filter((t) => t.date.startsWith(m))),
    };
  });
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  let deg = 0;
  const cats = Object.entries(r.categories).sort((a, b) => b[1] - a[1]);
  const colors = cats.map(([, v], j) => {
    const start = deg;
    deg += (360 * v) / r.expense;
    return palette[j % palette.length] + " " + start + "deg " + deg + "deg";
  });
  return (
    <div className="cards">
      <section className="stack">
        <h2>カテゴリ別支出</h2>
        {r.expense > 0 ? (
          <>
            <div
              className="donut"
              style={{ background: "conic-gradient(" + colors.join(",") + ")" }}
            >
              <strong>{yen(r.expense)}</strong>
            </div>
            {cats.map(([k, v], j) => (
              <div className="row" key={k}>
                <span>
                  <i
                    className="swatch"
                    style={{ background: palette[j % palette.length] }}
                  />
                  {k}
                </span>
                <b>{yen(v)}</b>
              </div>
            ))}
          </>
        ) : (
          <Empty>今月の支出はありません</Empty>
        )}
        <h3>決済方法別</h3>
        {Object.entries(paymentMethodLabels).map(([k, v]) => (
          <div className="row" key={k}>
            <small>{v}</small>
            {yen(
              sum(
                r.expenses.filter((x) => x.paymentMethod === k),
                (x) => x.amount,
              ),
            )}
          </div>
        ))}
      </section>
      <section className="stack">
        <h2>月別推移</h2>
        <small>緑は収入、青は支出</small>
        <div className="trend">
          {months.map((x) => (
            <div key={x.m}>
              <div
                aria-label={x.m + " 収入 " + x.income + " 支出 " + x.expense}
              >
                <i style={{ height: (x.income / max) * 100 + "%" }} />
                <i style={{ height: (x.expense / max) * 100 + "%" }} />
              </div>
              <small>{+x.m.slice(5)}月</small>
            </div>
          ))}
        </div>
        <Stats
          rows={[
            ["前月比・収入", yen(r.income - last.income)],
            ["前月比・支出", yen(r.expense - last.expense)],
          ]}
        />
        <h3>予算の消化状況</h3>
        {Object.entries(data.budgets).map(([k, n]) => {
          const v = k === "食費" ? r.food : (r.categories[k] ?? 0);
          return (
            n > 0 && (
              <div key={k}>
                <div className="row">
                  <b>{k}</b>
                  <small>
                    {yen(v)} / {yen(n)}
                  </small>
                </div>
                <Bar n={v} total={n} />
              </div>
            )
          );
        })}
      </section>
      <section className="stack">
        <h2>自炊と食費</h2>
        <Stats
          rows={[
            ["食費合計", yen(r.food)],
            ["自炊用食材", yen(r.categories["自炊用食材"] ?? 0)],
            ["外食費", yen(r.categories["外食"] ?? 0)],
            ["自炊", r.dishes.length + "回"],
            ["人数", r.servings + "人"],
            ["平均 / 人", yen(r.average)],
            ["使い切り", r.used + "点"],
            ["廃棄原価", yen(r.waste)],
            ["現在の在庫原価", yen(r.fridge)],
            ["推定節約額", yen(r.saved)],
          ]}
        />
        <small>
          在庫・廃棄は原価が分かる分のみ。平均・節約額は全材料の原価が分かる料理で計算（除外{" "}
          {r.excluded}件）。節約額は収支に含みません。
        </small>
      </section>
      <section className="stack">
        {[r.top, r.frequent].map((rows, j) => (
          <div key={j}>
            <h2>{j ? "よく買った食材" : "よく作った料理"}</h2>
            {!rows.length && <Empty>記録はまだありません</Empty>}
            {rows.map(([name, n], index) => (
              <div key={name} className="row line">
                <b>
                  {index + 1}　{name}
                </b>
                {n}回
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
export function Books() {
  const { data, focus, open } = useApp();
  const tabs = ["明細", "カレンダー", "固定費", "月次レポート"] as const;
  const [tab, choose] = useState<(typeof tabs)[number]>(
    focus === "report" ? "月次レポート" : "明細",
  );
  const [date, set] = useState(todayIso()),
    [q, search] = useState("");
  const modes = ["月別", "週別", "日別"] as const;
  const [mode, select] = useState<(typeof modes)[number]>("月別");
  const m = date.slice(0, 7);
  const start = new Date(date + "T12:00:00");
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const inRange = (d: string) =>
    mode === "月別"
      ? d.startsWith(m)
      : mode === "日別"
        ? d === date
        : d >= toIsoDate(start) && d <= toIsoDate(end);
  const range = data.transactions.filter((x) => inRange(x.date));
  const r = summarize(range);
  const months = new Set([
    m,
    toIsoDate(start).slice(0, 7),
    toIsoDate(end).slice(0, 7),
  ]);
  const unpaid = sum(
    data.recurringExpenses,
    (x) =>
      [...months].flatMap((k) => outstanding(x, k)).filter(inRange).length *
      x.amount,
  );
  const records = (q ? data.transactions : range)
    .filter((t) =>
      [
        t.category,
        t.memo,
        t.store,
        t.date,
        ...(t.items?.map((x) => x.name) ?? []),
      ]
        .join(" ")
        .includes(q),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="stack">
      <div className="month row">
        <button
          aria-label="前月"
          onClick={() => set(monthShift(m, -1) + "-01")}
        >
          <ChevronLeft />
        </button>
        <input
          aria-label="対象月"
          type="month"
          value={m}
          onChange={(e) => {
            if (e.target.value) set(e.target.value + "-01");
          }}
        />
        <button aria-label="翌月" onClick={() => set(monthShift(m, 1) + "-01")}>
          <ChevronRight />
        </button>
      </div>
      <Tabs
        names={tabs}
        value={tab}
        on={(v) => {
          choose(v);
          select("月別");
          search("");
        }}
      />
      {tab === "明細" ? (
        <>
          <section className="stack">
            <Tabs names={modes} value={mode} on={select} />
            {mode !== "月別" && (
              <Field
                type="date"
                label={
                  mode === "週別"
                    ? toIsoDate(start) + " 〜 " + toIsoDate(end)
                    : "日付"
                }
                value={date}
                on={(d) => d && set(d)}
              />
            )}
            <Stats
              rows={[
                ["確定収入", yen(r.income)],
                ["確定支出", yen(r.expense)],
                ["収支", yen(r.balance)],
              ]}
            />
            <small>
              収入予定{" "}
              {yen(
                sum(
                  r.planned.filter((x) => x.type === "income"),
                  (x) => x.amount,
                ),
              )}
              　未払い（固定費含む）
              {yen(
                unpaid +
                  sum(
                    r.planned.filter((x) => x.type === "expense"),
                    (x) => x.amount,
                  ),
              )}
            </small>
          </section>
          <section>
            <Head title={q ? "全期間の検索結果" : "収支の記録"}>
              <button
                className="soft"
                onClick={() => open("支出登録", <Entry mode="expense" />)}
              >
                <Plus />
                支出
              </button>
            </Head>
            <input
              type="search"
              aria-label="記録を検索"
              placeholder="全期間から店舗・商品・メモを検索"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            {records.map((t) => (
              <RecordRow key={t.id} t={t} />
            ))}
            {!records.length && <Empty>記録がありません</Empty>}
          </section>
        </>
      ) : tab === "カレンダー" ? (
        <Calendar
          month={m}
          pick={(v) => {
            set(v);
            select("日別");
            choose("明細");
          }}
        />
      ) : tab === "固定費" ? (
        <Fixed month={m} />
      ) : (
        <Analysis month={m} />
      )}
    </div>
  );
}
