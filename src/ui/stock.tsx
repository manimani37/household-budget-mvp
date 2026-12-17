import { useState } from "react";
import { Plus, ShoppingBasket, Snowflake, ChevronRight } from "lucide-react";
import {
  Ingredient,
  storageLocationLabels,
  expiryTypeLabels,
  IngredientUnit,
  ingredientUnitOptions,
  Material,
} from "@/types/domain";
import {
  Amount,
  Form,
  Stores,
  Field,
  Select,
  Check,
  Head,
  Expiry,
  Empty,
  Tabs,
  Del,
  useApp,
  Stats,
  Bar,
  yen,
} from "./common";
import { Entry } from "./entry";
import { cost, quantity, fmt, base, factor } from "@/lib/units";
import { identity, consume, split, usable } from "@/lib/cooking";
import { todayIso } from "@/lib/date";
import { prices, sum } from "@/lib/analysis";
import { blankLine } from "@/lib/purchase";
import { addShopping } from "@/lib/recipes";
import { getActiveIngredients } from "@/lib/calculations";
import { createId } from "@/lib/repository";

function EditStock({ item: i }: { item: Ingredient }) {
  const { data, commit } = useApp();
  const [x, set] = useState(i);
  const [original, total] = useState(String(i.original || ""));
  const [ratio, rate] = useState(
    i.conversion ? String(i.conversion.amount) : "",
  );
  const [other, to] = useState<IngredientUnit>(i.conversion?.unit ?? "g");
  const locked =
    !!i.parentId ||
    !!i.discarded ||
    data.cookedDishes.some((d) =>
      d.ingredients.some((p) => p.ingredientId === i.id),
    );
  const patch = (v: Partial<Ingredient>) => set({ ...x, ...v });
  function save() {
    const n = quantity(original);
    if (
      !x.name.trim() ||
      !n ||
      !quantity(x.quantity) ||
      quantity(x.quantity) > n ||
      (ratio && !quantity(ratio))
    )
      throw Error("総量・残量・換算を確認してください");
    if (
      locked &&
      (i.unit !== x.unit ||
        i.price !== x.price ||
        n !== i.original ||
        quantity(i.quantity) !== quantity(x.quantity))
    )
      throw Error("履歴のある在庫です。数量は使用・取り消しで変更してください");
    const item = {
      ...x,
      original: n,
      estimated: x.expiryDate ? x.estimated : false,
      expiryType: x.expiryDate ? x.expiryType : ("none" as const),
      unverified: false,
      conversion: ratio ? { amount: quantity(ratio), unit: other } : undefined,
      updatedAt: new Date().toISOString(),
    };
    commit({
      ...data,
      ingredients: data.ingredients.map((y) => (i.id === y.id ? item : y)),
    });
  }
  return (
    <Form save={save}>
      <Field
        label="食材名"
        required
        value={x.name}
        on={(name) => patch({ name })}
      />
      <div className="two">
        <Field
          type="date"
          label="購入日"
          required
          value={x.purchaseDate}
          on={(purchaseDate) => patch({ purchaseDate })}
        />
        <Field
          label="購入店舗"
          list="stores"
          value={x.store ?? ""}
          on={(store) => patch({ store })}
        />
      </div>
      <Stores />
      <Field
        label="購入金額（円）"
        disabled={locked}
        value={x.price || ""}
        type="number"
        min="0"
        on={(s) => patch({ price: +s })}
      />
      <div className="two">
        <Field
          label="購入時の総量"
          value={original}
          on={total}
          disabled={locked}
        />
        <Field
          label="残量"
          value={x.quantity}
          disabled={locked}
          on={(quantity) => patch({ quantity })}
        />
      </div>
      {!locked ? (
        <Select
          label="単位"
          options={ingredientUnitOptions}
          value={x.unit}
          on={(unit) => patch({ unit })}
        />
      ) : (
        <small>{x.unit} · 履歴や小分けのある在庫は原価を固定しています。</small>
      )}
      <Select
        label="保存場所"
        value={x.storageLocation}
        on={(storageLocation) => patch({ storageLocation })}
        options={storageLocationLabels}
      />
      <div className="two">
        <Select
          label="期限の種類"
          value={x.expiryType}
          options={expiryTypeLabels}
          on={(expiryType) =>
            patch({
              expiryType,
              expiryDate: expiryType === "none" ? "" : x.expiryDate,
              estimated: false,
            })
          }
        />
        <Field
          type="date"
          label="期限"
          value={x.expiryDate}
          on={(expiryDate) =>
            patch({
              expiryDate,
              estimated: false,
              expiryType:
                x.expiryType === "none" ? "best_before" : x.expiryType,
            })
          }
        />
      </div>
      <div className="two">
        <Field
          type="date"
          label="開封日"
          value={x.openedDate ?? ""}
          on={(openedDate) =>
            patch({
              openedDate,
              openedStatus: openedDate ? "opened" : "unopened",
            })
          }
        />
        <Field
          type="date"
          label="冷凍日"
          value={x.frozenDate ?? ""}
          on={(frozenDate) => patch({ frozenDate })}
        />
      </div>
      <Field label="メモ" value={x.memo} on={(memo) => patch({ memo })} />
      <details>
        <summary>単位の換算を登録</summary>
        <Amount
          label={"1" + x.unit + " あたり"}
          amount={ratio}
          unit={other}
          on={(v) => {
            if (v.amount !== undefined) rate(v.amount);
            if (v.unit) to(v.unit);
          }}
        />
      </details>
      {!locked && (
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (confirm("在庫を削除しますか？ 家計簿の支出は残ります。"))
              commit(
                {
                  ...data,
                  ingredients: data.ingredients.filter((y) => y.id !== i.id),
                },
                "在庫を削除しました",
              );
          }}
        >
          在庫を削除
        </button>
      )}
    </Form>
  );
}
function Manage({ item: i }: { item: Ingredient }) {
  const { data, commit, open, go } = useApp();
  const [s, set] = useState(""),
    [count, divide] = useState("4"),
    [freeze, cold] = useState(true);
  const remain = quantity(i.quantity);
  function update(fn: () => Ingredient[], msg: string) {
    commit(
      () => ({
        ...data,
        ingredients: data.ingredients.flatMap((y) =>
          y.id === i.id ? fn() : [y],
        ),
      }),
      msg,
    );
  }
  const grouped = i.parentId
    ? data.ingredients.filter((y) => y.parentId === i.parentId)
    : [i];
  return (
    <div className="stack">
      <div className="row">
        <h2>
          {fmt(remain)}
          {i.unit}{" "}
          <small>
            {" "}
            / {fmt(i.original)}
            {i.unit}
          </small>
        </h2>
        <Expiry i={i} />
      </div>
      <Bar n={remain} total={i.original} />
      <p>
        {storageLocationLabels[i.storageLocation]}　{i.expiryDate}　
        {i.openedStatus === "opened" && "開封済み " + (i.openedDate ?? "")}{" "}
        {i.frozenDate && "冷凍 " + i.frozenDate}
      </p>
      <small>
        {i.purchaseDate}　{i.store} {i.memo}
      </small>
      <Stats
        rows={[
          ["購入量", fmt(sum(grouped, (y) => y.original)) + i.unit],
          ["購入額", i.price ? yen(sum(grouped, (y) => y.price)) : "未登録"],
          [
            "1" + i.unit + "あたり",
            cost(i, 1) ? fmt(cost(i, 1)!) + "円" : "未計算",
          ],
          ["残りの原価", yen(cost(i))],
        ]}
      />
      {i.unverified && (
        <small>移行データです。購入時の総量をご確認ください。</small>
      )}
      <div className="two">
        <button
          className="soft"
          onClick={() => open("在庫を編集", <EditStock item={i} />)}
        >
          編集
        </button>
        <button className="soft" onClick={() => go("レシピ帳", i.name)}>
          レシピを見る
        </button>
      </div>
      <button
        className="primary"
        onClick={() => update(() => [consume(i, remain)], "使い切りました")}
      >
        使い切った
      </button>
      <Field
        label={"使用・廃棄量（" + i.unit + "）"}
        placeholder="例 1/2"
        value={s}
        on={set}
      />
      <div className="two">
        <button
          className="soft"
          onClick={() =>
            update(() => [consume(i, quantity(s))], "使用を記録しました")
          }
        >
          一部使用した
        </button>
        <button
          className="danger"
          onClick={() => {
            if (confirm((s || "残りすべて") + " を廃棄しますか？"))
              update(
                () => [consume(i, s ? quantity(s) : remain, true)],
                "廃棄を記録しました",
              );
          }}
        >
          廃棄した
        </button>
      </div>
      <button
        className="soft"
        onClick={() =>
          update(
            () => [
              { ...i, storageLocation: "freezer", frozenDate: todayIso() },
            ],
            "期限は変えずに冷凍しました",
          )
        }
      >
        <Snowflake />
        冷凍した
      </button>
      <details>
        <summary>小分けにする</summary>
        <Field
          label="何等分にしますか"
          type="number"
          value={count}
          on={divide}
        />
        <Check label="小分けして冷凍" value={freeze} on={cold} />
        <button
          className="primary"
          onClick={() =>
            update(() => split(i, +count, freeze), "小分けしました")
          }
        >
          {+count > 1 ? fmt(remain / +count) + i.unit + "ずつ" : ""}分ける
        </button>
      </details>
    </div>
  );
}
export function StockRow({ item: i }: { item: Ingredient }) {
  const { open } = useApp();
  return (
    <button className="lot" onClick={() => open(i.name, <Manage item={i} />)}>
      <span className="grow">
        <span className="row">
          <b>{i.name}</b>
          <strong>
            {fmt(quantity(i.quantity))}
            {i.unit}
          </strong>
        </span>
        <Bar n={quantity(i.quantity)} total={i.original} />
        <span className="row">
          <small>
            {storageLocationLabels[i.storageLocation]} ·{" "}
            {i.purchaseDate.slice(5).replace("-", "/")} {i.store}
          </small>
          <Expiry i={i} />
        </span>
      </span>
      <ChevronRight size={18} />
    </button>
  );
}
export function Pantry() {
  const { data, open, go } = useApp();
  const [place, filter] = useState(""),
    [q, query] = useState(""),
    [order, sort] = useState("期限順"),
    [group, toggle] = useState(false);
  const tabs = ["在庫", "価格比較", "使用・廃棄"] as const;
  const [tab, choose] = useState<(typeof tabs)[number]>("在庫");
  const key = identity(data);
  const items = getActiveIngredients(data.ingredients).filter(
    (i) =>
      (!place || i.storageLocation === place) &&
      (!q || i.name.includes(q) || key(i.name) === key(q)),
  );
  if (order === "購入順")
    items.sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  if (order === "残量順")
    items.sort(
      (a, b) =>
        quantity(a.quantity) * factor(a.unit) -
        quantity(b.quantity) * factor(b.unit),
    );
  const groups = new Map<string, Ingredient[]>();
  items.forEach((i) => {
    const k = key(i.name) + base(i.unit);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const past = data.ingredients.filter(
    (i) => i.status !== "active" || i.discarded,
  );
  return (
    <div className="stack">
      <Tabs names={tabs} value={tab} on={choose} />
      {tab === "在庫" ? (
        <>
          <div className="row">
            <input
              type="search"
              placeholder="食材を検索"
              aria-label="食材を検索"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
            <button
              className="primary"
              onClick={() => open("食材登録", <Entry mode="stock" />)}
            >
              <Plus />
              追加
            </button>
          </div>
          <div className="two">
            <Select
              label="保存場所"
              value={place}
              options={{ "": "すべて", ...storageLocationLabels }}
              on={filter}
            />
            <Select
              label="並び替え"
              value={order}
              options={["期限順", "購入順", "残量順"]}
              on={sort}
            />
          </div>
          <section>
            <div className="row">
              <h2>{items.length} 点</h2>
              <Check label="同じ食材をまとめる" value={group} on={toggle} />
            </div>
            {!items.length && <Empty>表示できる在庫がありません</Empty>}
            {group
              ? [...groups].map(([k, g]) => (
                  <details key={k}>
                    <summary>
                      {g[0].name}　
                      {fmt(
                        sum(g, (i) => quantity(i.quantity) * factor(i.unit)),
                      )}
                      {base(g[0].unit)} · {g.length}点
                    </summary>
                    {g.map((i) => (
                      <StockRow key={i.id} item={i} />
                    ))}
                  </details>
                ))
              : items.map((i) => <StockRow key={i.id} item={i} />)}
          </section>
          <button className="soft" onClick={() => go("買い物リスト")}>
            <ShoppingBasket />
            買い物リストへ
          </button>
        </>
      ) : tab === "価格比較" ? (
        <Prices />
      ) : (
        <section>
          {!past.length && <Empty>記録はまだありません</Empty>}
          {past.map((i) => (
            <article key={i.id}>
              <b>{i.name}</b>
              <small>
                {i.finishedDate} {i.status === "used" ? "使い切り" : ""}{" "}
                {!!i.discarded &&
                  "廃棄 " +
                    fmt(i.discarded) +
                    i.unit +
                    " · " +
                    yen(cost(i, i.discarded))}
              </small>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
function Prices() {
  const { data } = useApp();
  const names = [
    ...new Set(
      data.ingredients
        .filter((i) => !i.unverified && !i.sample && i.price && i.store)
        .map((i) => i.name),
    ),
  ];
  const [name, choose] = useState(names[0] ?? ""),
    [u, unit] = useState<IngredientUnit>(),
    [since, set] = useState("");
  const units = [
    ...new Set(
      data.ingredients.filter((i) => i.name === name).map((i) => base(i.unit)),
    ),
  ];
  const { rows, stores, label } = prices(
    data,
    name,
    u ?? units[0] ?? "個",
    since,
  );
  const max = Math.max(1, ...rows.map((x) => x.price));
  return (
    <section className="stack">
      {!names.length ? (
        <Empty>
          店舗・金額・総量を登録すると単価を比較できます。サンプルと未確認の移行データは除外します。
        </Empty>
      ) : (
        <>
          <div className="two">
            <Select
              label="食材"
              value={name}
              options={names}
              on={(v) => {
                choose(v);
                unit(undefined);
              }}
            />
            <Select
              label="比較単位"
              value={u ?? units[0]}
              options={units}
              on={unit}
            />
          </div>
          <Field
            label="購入日（この日以降）"
            type="date"
            value={since}
            on={set}
          />
          {rows.length ? (
            <>
              <Head title={label + " あたり"} />
              <Stats
                rows={[
                  ["直近", yen(rows[0].price)],
                  ["最安", yen(Math.min(...rows.map((i) => i.price)))],
                  [
                    "前回比",
                    rows[1] ? yen(rows[0].price - rows[1].price) : "—",
                  ],
                ]}
              />
              <h3>店舗別の平均</h3>
              {stores.map((x) => (
                <div key={x.store}>
                  <div className="row">
                    <b>
                      {x.store} · {x.count}回
                    </b>
                    {yen(x.average)}
                  </div>
                  <Bar n={x.average} total={max} />
                </div>
              ))}
              <h3>単価の推移</h3>
              {rows.map((x, j) => (
                <div key={j}>
                  <div className="row">
                    <small>
                      {x.date} · {x.store}
                    </small>
                    {yen(x.price)}
                  </div>
                  <Bar n={x.price} total={max} />
                </div>
              ))}
            </>
          ) : (
            <Empty>該当する購入がありません</Empty>
          )}
        </>
      )}
    </section>
  );
}
export function Shopping() {
  const { data, commit, open } = useApp();
  const [name, set] = useState(""),
    [m, patch] = useState<Material>({ name: "", unit: "個", amount: "1" });
  const items = data.shopping.filter((x) => x.amount > 0);
  const key = identity(data);
  const low = data.ingredients
    .filter(
      (i, j, all) =>
        all.findIndex(
          (y) => key(y.name) === key(i.name) && base(y.unit) === base(i.unit),
        ) === j,
    )
    .filter(
      (i) =>
        sum(
          data.ingredients.filter(
            (y) =>
              usable(y) &&
              key(y.name) === key(i.name) &&
              base(y.unit) === base(i.unit),
          ),
          (y) => quantity(y.quantity) * factor(y.unit),
        ) <=
        i.original * factor(i.unit) * 0.25,
    );
  const estimates = items.map((x) => {
    const p = prices(data, x.name, x.unit);
    return p.rows.length
      ? (p.rows[0].price * x.amount * factor(x.unit)) / p.size
      : null;
  });
  const selected = items.filter((x) => x.checked);
  function buy() {
    const lines = (selected.length ? selected : items).map((x) => ({
      ...blankLine(),
      shoppingId: x.id,
      name: x.name,
      amount: String(x.amount),
      unit: x.unit,
    }));
    open("購入登録", <Entry mode="expense" lines={lines} />);
  }
  return (
    <div className="stack">
      <section>
        <Head title={"購入予定 " + items.length + "点"}>
          <b>約 {yen(sum(estimates, (x) => x ?? 0))}</b>
        </Head>
        <small>
          直近の単価から計算 · 未計算{" "}
          {estimates.filter((x) => x === null).length}点
        </small>
        {!items.length && <Empty>レシピの不足分をここにまとめられます</Empty>}
        {items.map((x, j) => (
          <div className="row line" key={x.id}>
            <Check
              label={x.name + " " + fmt(x.amount) + x.unit}
              value={x.checked}
              on={(checked) =>
                commit(
                  {
                    ...data,
                    shopping: data.shopping.map((s) =>
                      s === x ? { ...s, checked } : s,
                    ),
                  },
                  "チェックを更新しました",
                )
              }
            />
            <small>{yen(estimates[j])}</small>
            <Del
              on={() =>
                commit(
                  { ...data, shopping: data.shopping.filter((s) => s !== x) },
                  "リストから削除しました",
                )
              }
            />
          </div>
        ))}
        {!!items.length && (
          <button className="fill primary" onClick={buy}>
            {selected.length ? "チェックした商品" : "全商品"}を購入登録
          </button>
        )}
      </section>
      <section className="stack">
        <Head title="買いたいものを追加" />
        <Field label="食材名" value={name} on={set} />
        <Amount label="必要な総量" {...m} on={(v) => patch({ ...m, ...v })} />
        <button
          className="soft"
          disabled={!name.trim() || !quantity(m.amount)}
          onClick={() => {
            if (
              commit(
                () => addShopping(data, [{ ...m, name }], createId("manual")),
                "在庫を差し引きました",
              )
            )
              set("");
          }}
        >
          不足分を追加
        </button>
      </section>
      {!!low.length && (
        <section>
          <Head title="在庫切れ・残りわずか" />
          {low.map((i) => (
            <div key={i.id} className="row">
              <b>{i.name}</b>
              <button
                className="link"
                onClick={() =>
                  commit(
                    () =>
                      addShopping(
                        data,
                        [
                          {
                            name: i.name,
                            amount: String(i.original),
                            unit: i.unit,
                          },
                        ],
                        "low-" + i.id,
                      ),
                    "不足分を追加しました",
                  )
                }
              >
                <Plus />
                {fmt(i.original)}
                {i.unit}まで補充
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
