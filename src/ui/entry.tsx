import { useState } from "react";
import { Plus, Camera, ImagePlus } from "lucide-react";
import {
  useApp,
  Field,
  Select,
  Form,
  Check,
  Amount,
  Del,
  Stores,
  yen,
} from "./common";
import {
  expenseCategories,
  incomeCategories,
  storageLocationLabels,
  Transaction,
  PurchaseLine,
  paymentMethodLabels,
  PaymentMethod,
} from "@/types/domain";
import { blankLine, purchase, subtotal, parseReceipt } from "@/lib/purchase";
import { fmt, quantity } from "@/lib/units";
import { todayIso, toIsoDate } from "@/lib/date";
import {
  findIngredientByName,
  mergeIngredientDictionaries,
} from "@/lib/ingredients";
import { createId } from "@/lib/repository";
import { pending } from "@/lib/analysis";

type Mode = "expense" | "income" | "receipt" | "stock";
export function Entry({
  mode,
  edit,
  lines,
}: {
  mode: Mode;
  edit?: Transaction;
  lines?: PurchaseLine[];
}) {
  const { data, commit, fail } = useApp();
  const [record, setRecord] = useState(false);
  const stockOnly = mode === "stock" && !record,
    income = mode === "income";
  const [id] = useState(() => createId("txn"));
  const [products, list] = useState<PurchaseLine[]>(
    lines ?? (stockOnly ? [blankLine()] : []),
  );
  const items = products;
  const [date, day] = useState(edit?.date ?? todayIso()),
    [store, shop] = useState(edit?.store ?? ""),
    [memo, note] = useState(edit?.memo ?? "");
  const [total, amount] = useState(edit ? String(edit.amount) : ""),
    [tax, setTax] = useState(""),
    [discount, off] = useState("");
  const [method, pay] = useState<PaymentMethod>(
    edit?.paymentMethod ?? (income ? "bank_transfer" : "cash"),
  );
  const [category, cat] = useState(
      edit?.category ?? (income ? "給与" : "食費"),
    ),
    [planned, expected] = useState(edit ? pending(edit) : false);
  const [rate, wage] = useState(""),
    [hours, time] = useState("");
  const [progress, scan] = useState<number>(),
    [raw, text] = useState("");
  const [preview, photo] = useState("");
  const estimate = subtotal(items) + Number(tax) - Number(discount);
  const final = total ? Number(total) : estimate;
  const dict = mergeIngredientDictionaries(data.userIngredientDictionary);
  function parse(s: string) {
    const b = parseReceipt(s);
    shop(b.store);
    day(b.date);
    amount(b.total);
    setTax(String(b.tax || ""));
    off(String(b.discount || ""));
    list(b.items);
    text(s);
    if (!b.items.length && !b.total)
      fail(Error("商品や合計を確認できません。手入力で補足してください。"));
  }
  async function read(file?: File) {
    if (!file) return;
    scan(0);
    try {
      const reader = new FileReader();
      reader.onload = () => photo(String(reader.result));
      reader.readAsDataURL(file);
      const { recognize } = await import("tesseract.js");
      const assets = new URL("/ocr", window.location.origin).href;
      const result = await recognize(file, "jpn+eng", {
        workerPath: assets + "/worker.min.js",
        workerBlobURL: false,
        corePath: assets,
        langPath: assets,
        cachePath: "v2-lstm",
        logger: (m) => {
          if (m.status === "recognizing text")
            scan(30 + Math.round(m.progress * 70));
          else if (m.status === "loading language traineddata")
            scan(10 + Math.round(m.progress * 15));
          else if (m.status === "loading tesseract core")
            scan(Math.round(m.progress * 10));
        },
      });
      parse(result.data.text);
    } catch {
      fail(Error("読み取れませんでした。撮り直すか手入力してください。"));
    } finally {
      scan(undefined);
    }
  }
  function save() {
    let items = products;
    if (progress !== undefined) throw Error("読み取り中です");
    if (!stockOnly && (!Number.isSafeInteger(final) || final <= 0))
      throw Error("合計金額を入力してください");
    if (items.some((x) => x.stock) && (planned || date > todayIso()))
      throw Error("在庫の追加には購入済みの日付を指定してください");
    const now = new Date().toISOString();
    const txn: Transaction = {
      id,
      createdAt: now,
      ...edit,
      type: income ? "income" : "expense",
      date,
      amount: final,
      store: store.trim(),
      memo,
      category: items[0]?.category ?? category,
      paymentMethod: method,
      planned: planned || date > todayIso(),
      updatedAt: now,
    };
    if (edit) {
      commit(
        {
          ...data,
          transactions: data.transactions.map((t) =>
            t.id === edit.id ? txn : t,
          ),
        },
        "記録を更新しました",
      );
      return;
    }
    if (items.length === 1 && !items[0].price && final > 0 && !stockOnly)
      items = [{ ...items[0], price: String(final) }];
    if (items.length)
      Object.assign(txn, {
        items,
        discount: Number(discount),
        tax: Number(tax),
      });
    commit(
      () => purchase(data, txn, stockOnly),
      stockOnly
        ? "冷蔵庫に追加しました"
        : income
          ? "収入を登録しました"
          : "支出を登録しました",
    );
  }
  const categories = income ? incomeCategories : expenseCategories;
  return (
    <Form
      save={save}
      label={
        edit
          ? "変更を保存"
          : stockOnly
            ? "食材を登録"
            : income
              ? "収入を登録"
              : items.length
                ? "購入を確定"
                : "支出を登録"
      }
    >
      {mode === "receipt" && (
        <>
          <div className="two">
            {[true, false].map((camera) => (
              <label key={String(camera)} className="upload">
                {camera ? (
                  <>
                    <Camera />
                    撮影
                  </>
                ) : (
                  <>
                    <ImagePlus />
                    画像を選ぶ
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture={camera ? "environment" : undefined}
                  disabled={progress !== undefined}
                  onChange={(e) => read(e.target.files?.[0])}
                />
              </label>
            ))}
          </div>
          {preview && <img className="preview" src={preview} alt="レシート" />}
          {progress !== undefined && (
            <p role="status">読み取り中… {progress}%</p>
          )}
          <details>
            <summary>レシートの文字を確認・貼り付け</summary>
            <textarea
              aria-label="レシートの文字"
              value={raw}
              onChange={(e) => text(e.target.value)}
            />
            <button type="button" className="soft" onClick={() => parse(raw)}>
              明細に反映
            </button>
          </details>
        </>
      )}
      <div className="two">
        <Field
          type="date"
          required
          label="日付"
          value={date}
          on={(v) => {
            day(v);
            expected(v > todayIso());
          }}
        />
        {!income ? (
          <Field
            label="店舗名"
            value={store}
            on={shop}
            list="stores"
            placeholder="スーパー名など"
          />
        ) : (
          <Select
            label="カテゴリ"
            options={categories}
            value={category}
            on={cat}
          />
        )}
      </div>
      <Stores />
      {mode === "stock" && (
        <Check label="家計簿にも支出を登録" value={record} on={setRecord} />
      )}
      {!stockOnly && (
        <div className="two">
          <Select
            label="決済方法"
            value={method}
            options={paymentMethodLabels}
            on={pay}
          />
          {!items.length && !income && !edit?.items?.length ? (
            <Select
              label="カテゴリ"
              value={category}
              options={[...new Set([...categories, category])]}
              on={cat}
            />
          ) : (
            <Check
              label={income ? "予定収入" : "未払い"}
              value={planned}
              on={expected}
            />
          )}
        </div>
      )}
      {!items.length && !income && !stockOnly && !edit?.items?.length && (
        <Check label="未払い" value={planned} on={expected} />
      )}
      {income && category === "給与" && (
        <details>
          <summary>時給で計算</summary>
          <div className="two">
            <Field
              label="時給（円）"
              type="number"
              min="0"
              value={rate}
              on={wage}
            />
            <Field
              label="勤務時間"
              type="number"
              step="any"
              min="0"
              value={hours}
              on={time}
            />
          </div>
          <button
            type="button"
            className="soft"
            onClick={() => amount(String(Math.round(+rate * +hours)))}
          >
            {yen(+rate * +hours)} を入力
          </button>
        </details>
      )}
      {items.map((x, j) => {
        const patch = (v: Partial<PurchaseLine>) =>
          list(items.map((y) => (x === y ? { ...y, ...v } : y)));
        const food = findIngredientByName(x.name, dict);
        const q = quantity(x.amount) * Number(x.count);
        return (
          <div className="block stack" key={x.id}>
            <div className="row">
              <b>商品 {j + 1}</b>
              {(mode !== "stock" || items.length > 1) && (
                <Del on={() => list(items.filter((y) => y !== x))} />
              )}
            </div>
            <div className="two">
              <Field
                required
                label="商品名"
                list="names"
                value={x.name}
                on={(name) => {
                  const item = findIngredientByName(name, dict);
                  patch({
                    name,
                    storage: item?.storageType ?? x.storage,
                    ...(x.estimated ? { estimated: false, expiry: "" } : {}),
                  });
                }}
                placeholder="豚ひき肉"
              />
              <Field
                label="商品金額（円・合計）"
                type="number"
                min="0"
                value={x.price}
                on={(price) => patch({ price })}
              />
            </div>
            <div className="two">
              <Field
                label="購入数"
                type="number"
                min="1"
                required
                value={x.count}
                on={(count) => patch({ count })}
              />
              {!stockOnly && (
                <Select
                  label="カテゴリ"
                  value={x.category}
                  options={expenseCategories}
                  on={(category) =>
                    patch({ category, stock: category === "自炊用食材" })
                  }
                />
              )}
            </div>
            {!stockOnly && (
              <Check
                label="食材ストックに追加"
                value={x.stock}
                on={(stock) => patch({ stock })}
              />
            )}
            <Amount
              label="1点の内容量"
              amount={x.amount}
              unit={x.unit}
              on={patch}
            />
            {q > 0 && (
              <small>
                総量 {fmt(q)}
                {x.unit}{" "}
                {x.price && " · " + fmt(+x.price / q) + "円 / " + x.unit}
              </small>
            )}
            {x.stock && (
              <>
                <Select
                  label="保存場所"
                  value={x.storage}
                  options={storageLocationLabels}
                  on={(storage) => patch({ storage })}
                />
                <div className="two">
                  <Select
                    label="期限の種類"
                    value={x.kind}
                    options={{
                      best_before: "賞味期限",
                      use_by: "消費期限",
                      none: "期限なし",
                    }}
                    on={(kind) =>
                      patch({
                        kind,
                        estimated: false,
                        expiry: kind === "none" ? "" : x.expiry,
                      })
                    }
                  />
                  <Field
                    type="date"
                    label="期限（任意）"
                    disabled={x.kind === "none"}
                    value={x.expiry}
                    on={(expiry) => patch({ expiry, estimated: false })}
                  />
                </div>
                {food && !x.expiry && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      const dt = new Date(date + "T12:00:00");
                      dt.setDate(dt.getDate() + food.defaultExpiryDays);
                      patch({
                        storage: food.storageType,
                        kind: "best_before",
                        expiry: toIsoDate(dt),
                        estimated: true,
                      });
                    }}
                  >
                    辞書の目安を使う · {storageLocationLabels[food.storageType]}{" "}
                    {food.defaultExpiryDays}日
                  </button>
                )}
                {x.expiry && x.estimated && (
                  <small>目安です。パッケージの期限を優先してください。</small>
                )}
              </>
            )}
          </div>
        );
      })}
      <datalist id="names">
        {dict.map((x) => (
          <option value={x.displayName} key={x.id} />
        ))}
      </datalist>
      {!income && !edit && (
        <button
          type="button"
          className="soft"
          onClick={() => {
            list([
              ...items,
              {
                ...blankLine(),
                price: !items.length && mode === "expense" ? total : "",
              },
            ]);
            if (!items.length && mode === "expense") amount("");
          }}
        >
          <Plus />
          商品を追加
        </button>
      )}
      {!!items.length && !stockOnly && (
        <>
          <div className="two">
            <Field
              label="値引き（円）"
              type="number"
              min="0"
              value={discount}
              on={off}
            />
            <Field
              label="外税（円）"
              type="number"
              min="0"
              value={tax}
              on={setTax}
            />
          </div>
          <b>明細合計 {yen(estimate)}</b>
          {total && final !== estimate && (
            <p className="warn">
              差額 {yen(final - estimate)}
              。支出は入力した合計のみを計上し、カテゴリ別に按分します。
            </p>
          )}
        </>
      )}
      {!!edit?.items?.length && (
        <div className="block">
          {edit.items.map((x) => (
            <p key={x.id}>
              {x.name} × {x.count}　{yen(+x.price)}
            </p>
          ))}
          <small>
            変更は家計簿のみに反映します。在庫は冷蔵庫で編集できます。
          </small>
        </div>
      )}
      {!stockOnly && (
        <Field
          label={
            items.length ? "支払合計（円・空欄なら明細合計）" : "金額（円）"
          }
          type="number"
          min="1"
          placeholder={String(estimate)}
          value={total}
          on={amount}
        />
      )}
      <Field label="メモ" value={memo} on={note} />
      {edit && (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (
              confirm("家計簿の記録を削除しますか？ 登録済みの在庫は残ります。")
            )
              commit(
                {
                  ...data,
                  transactions: data.transactions.filter(
                    (t) => t.id !== edit.id,
                  ),
                },
                "削除しました",
              );
          }}
        >
          この記録を削除
        </button>
      )}
    </Form>
  );
}
