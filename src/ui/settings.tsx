import { useState } from "react";
import { Plus, Download, Upload, ChevronRight } from "lucide-react";
import { useApp, Data, Field, Select, Form } from "./common";
import {
  expenseCategories,
  storageLocationLabels,
  IngredientDictionaryItem,
} from "@/types/domain";
import { createId, emptyHouseholdData, decode, csv } from "@/lib/repository";
import { todayIso, toIsoDate } from "@/lib/date";
import { mergeIngredientDictionaries } from "@/lib/ingredients";
import { purchase, blankLine } from "@/lib/purchase";
export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const el = document.createElement("a");
  el.download = name;
  el.href = url;
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function DictionaryForm({ item }: { item?: IngredientDictionaryItem }) {
  const { data, commit } = useApp();
  const [r, set] = useState<IngredientDictionaryItem>(
    () =>
      item ?? {
        id: createId("word"),
        displayName: "",
        aliases: [],
        category: "未分類",
        storageType: "fridge",
        defaultExpiryDays: 7,
        recipeCategories: [],
        tags: [],
        compatibleIngredients: [],
      },
  );
  const patch = (x: Partial<IngredientDictionaryItem>) => set({ ...r, ...x });
  const others = data.userIngredientDictionary.filter((i) => i.id !== r.id);
  function save() {
    if (!r.displayName.trim()) throw Error("食材名を入力してください");
    commit(
      {
        ...data,
        userIngredientDictionary: [...others, { ...r, isUserDefined: true }],
      },
      "食材辞書を更新しました",
    );
  }
  return (
    <Form save={save}>
      <Field
        required
        label="食材名"
        list="foods"
        value={r.displayName}
        on={(displayName) => patch({ displayName })}
      />
      <datalist id="foods">
        {[...new Set(data.ingredients.map((x) => x.name))].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Field
        label="分類"
        value={r.category}
        on={(category) => patch({ category })}
      />
      <Select
        label="保存場所"
        options={storageLocationLabels}
        value={r.storageType}
        on={(storageType) => patch({ storageType })}
      />
      <Field
        type="number"
        min="0"
        required
        label="期限の目安（日）"
        value={r.defaultExpiryDays}
        on={(s) => patch({ defaultExpiryDays: +s })}
      />
      {(
        [
          "aliases",
          "recipeCategories",
          "tags",
          "compatibleIngredients",
        ] as const
      ).map((k, j) => (
        <Field
          key={k}
          label={
            ["別名", "料理カテゴリ", "タグ", "相性の良い食材"][j] +
            "（読点区切り）"
          }
          value={r[k].join("、")}
          on={(v) => patch({ [k]: v.split(/[,、]/) })}
        />
      ))}
      {item?.isUserDefined && (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (confirm("この辞書の変更を削除しますか？"))
              commit(
                { ...data, userIngredientDictionary: others },
                "辞書の変更を削除しました",
              );
          }}
        >
          変更を削除
        </button>
      )}
    </Form>
  );
}
function Dictionary() {
  const { data, open } = useApp();
  const [q, find] = useState("");
  return (
    <div className="stack">
      <div className="row">
        <input
          type="search"
          placeholder="食材・別名"
          value={q}
          onChange={(e) => find(e.target.value)}
        />
        <button
          className="soft"
          onClick={() => open("辞書に追加", <DictionaryForm />)}
        >
          <Plus />
          追加
        </button>
      </div>
      {mergeIngredientDictionaries(data.userIngredientDictionary)
        .filter((x) => [x.displayName, ...x.aliases].some((a) => a.includes(q)))
        .map((x) => (
          <button
            key={x.id}
            className="row line"
            onClick={() => open("辞書の編集", <DictionaryForm item={x} />)}
          >
            <b>{x.displayName}</b>
            <small>
              {x.category} · 目安 {x.defaultExpiryDays}日
            </small>
            <ChevronRight />
          </button>
        ))}
    </div>
  );
}
function Budget() {
  const { data, commit } = useApp();
  const [budgets, set] = useState(data.budgets),
    [price, meal] = useState(data.mealPrice);
  const keys = [
    ...new Set([
      "食費",
      ...expenseCategories,
      ...data.recurringExpenses.map((r) => r.category),
      ...data.transactions
        .filter((t) => t.type === "expense")
        .map((t) => t.category),
    ]),
  ];
  return (
    <Form
      save={() =>
        commit({ ...data, budgets, mealPrice: price }, "予算を設定しました")
      }
    >
      <Field
        label="外食1食の基準額（円）"
        type="number"
        min="0"
        value={price || ""}
        on={(v) => meal(+v)}
      />
      <small>推定節約額 ＝ 基準額 × 人数 − 自炊原価</small>
      <h3>毎月の予算（円）</h3>
      <div className="two">
        {keys.map((k) => (
          <Field
            label={k === "食費" ? "食費全体" : k}
            key={k}
            type="number"
            min="0"
            value={budgets[k] || ""}
            on={(v) => set({ ...budgets, [k]: +v })}
          />
        ))}
      </div>
    </Form>
  );
}
function sample(data: Data) {
  const date = todayIso(),
    now = new Date().toISOString();
  const items = ["卵", "玉ねぎ", "豆腐"].map((name, j) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + [5, 4, 1][j]);
    return {
      ...blankLine(),
      name,
      unit: j === 2 ? ("丁" as const) : ("個" as const),
      storage: j === 1 ? ("room" as const) : ("fridge" as const),
      amount: ["6", "2", "1"][j],
      price: ["250", "198", "128"][j],
      expiry: toIsoDate(dt),
    };
  });
  const next = purchase(data, {
    id: createId("sample"),
    type: "expense",
    date,
    category: "自炊用食材",
    paymentMethod: "cash",
    amount: 576,
    memo: "サンプル",
    items,
    createdAt: now,
    updatedAt: now,
    sample: true,
  });
  next.ingredients.forEach((i) => {
    if (items.some((x) => x.id === i.id)) i.sample = true;
  });
  return {
    ...next,
    transactions: [
      ...next.transactions,
      {
        ...next.transactions[0],
        type: "income" as const,
        id: createId("sample"),
        category: "給与",
        items: undefined,
        amount: 280000,
      },
    ],
  };
}
export function Preferences() {
  const { data, commit, open, fail } = useApp();
  const backup = () =>
    download(
      "使い切り家計簿-" + todayIso() + ".json",
      JSON.stringify(data, null, 2),
      "application/json",
    );
  async function restore(file?: File) {
    if (!file) return;
    try {
      const d = decode(await file.text());
      if (
        confirm(
          "収支 " +
            d.transactions.length +
            "件、食材 " +
            d.ingredients.length +
            "件、レシピ " +
            d.userRecipes.length +
            "件を含むデータで現在の内容を置き換えますか？ 変更前のJSONも保存します。",
        )
      ) {
        backup();
        commit(d, "復元しました");
      }
    } catch {
      fail(Error("復元できませんでした。家計簿のJSONをご確認ください。"));
    }
  }
  return (
    <div className="cards">
      <section className="stack">
        <h2>暮らしの設定</h2>
        <button
          className="row line"
          onClick={() => open("予算と外食の基準額", <Budget />)}
        >
          カテゴリ予算・外食の基準額
          <ChevronRight />
        </button>
        <button
          className="row line"
          onClick={() => open("食材辞書", <Dictionary />)}
        >
          食材辞書
          <ChevronRight />
        </button>
        <Select
          label="画面のテーマ"
          options={{ auto: "端末に合わせる", light: "ライト", dark: "ダーク" }}
          value={data.theme}
          on={(theme) => commit({ ...data, theme })}
        />
      </section>
      <section className="stack">
        <h2>データ管理</h2>
        <small>
          このブラウザ内に保存しています。端末の変更やブラウザのデータ消去前に、JSONを保存してください。
        </small>
        <button className="primary" onClick={backup}>
          <Download />
          JSONバックアップ
        </button>
        <label className="upload">
          <Upload />
          JSONから復元
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              restore(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <button
          className="soft"
          onClick={() =>
            download(
              "家計簿-" + todayIso() + ".csv",
              csv(data),
              "text/csv;charset=utf-8",
            )
          }
        >
          収支・在庫・調理のCSV出力
        </button>
        <details>
          <summary>サンプルと初期化</summary>
          {!data.transactions.length && !data.ingredients.length && (
            <button
              className="link"
              onClick={() =>
                commit(() => sample(data), "サンプルを追加しました")
              }
            >
              サンプルを追加
            </button>
          )}
          <button
            className="danger"
            onClick={() => {
              if (
                prompt(
                  "現在のデータを初期化する場合は「初期化」と入力してください。変更前のJSONも保存します。",
                ) === "初期化"
              ) {
                backup();
                commit(structuredClone(emptyHouseholdData), "初期化しました");
              }
            }}
          >
            データを初期化
          </button>
        </details>
        <small>使い切り家計簿　Version 2.0</small>
      </section>
    </div>
  );
}
