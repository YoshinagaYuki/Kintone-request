import {
  calcBestPrice,
  calculateUsageDays,
  oneMonthExcessDays,
  type PricingRow,
} from "./pricing";
import {
  destinationPrefecture,
  type TransportInput,
} from "../inventory/shipping-policy";
import { validDate } from "../inventory/gantt";
import { validateRentalPricing } from "./price-catalog";

// 2027年1月版の往復配送料表2枚と、巻末のクレーン専用表。単位は千円。
const zones = [
  ["東京都 神奈川県 埼玉県 千葉県 茨城県 栃木県 群馬県", 0, 0, 30],
  ["山梨県 長野県 静岡県 福島県", 10, 15, 40],
  ["新潟県 宮城県 山形県 愛知県 岐阜県 三重県", 20, 15, 40],
  ["富山県 石川県 福井県 岩手県 秋田県 青森県", 20, 15, 50],
  ["大阪府 京都府 滋賀県 奈良県 兵庫県 和歌山県", 30, 20, 60],
  [
    "岡山県 広島県 鳥取県 島根県 山口県 香川県 徳島県 高知県 愛媛県",
    30,
    20,
    70,
  ],
  ["福岡県 佐賀県 長崎県 大分県 熊本県 宮崎県 鹿児島県", 40, 30, 80],
  ["北海道", 40, 30, 90],
  ["沖縄県", 40, 30, 160],
] as const;
const key = (name: string) =>
  name.normalize("NFKC").replace(/\s/g, "").toLowerCase();
const small = "スティックキャッチ(小)",
  large = "スティックキャッチ(大)",
  pair = "スティックキャッチ(ペア)",
  duck = "あひるサンダー",
  crane = "クレーンゲーム";
const groups = new Map<string, 1 | 2 | 3>([
  [small, 1],
  [large, 1],
  [pair, 1],
  ["イライラスティック", 1],
  ["イライラスティックver.2", 1],
  ["jetcola", 1],
  [duck, 2],
  [duck + "v2", 2],
  ["hajicheck", 2],
  [crane, 3],
]);
type Dates = {
  start: string;
  end: string;
  deliveryRequired?: boolean;
  pickupRequired?: boolean;
};
function freight(names: string[], dates: Dates, t: TransportInput) {
  const manual = (reason: string) => ({
    delivery: null,
    route: reason + "のため配送費は手入力",
  });
  if (dates.deliveryRequired === false && dates.pickupRequired === false)
    return { delivery: 0, route: "往復とも手配なし" };
  if (dates.deliveryRequired === false || dates.pickupRequired === false)
    return manual("片道手配");
  if (
    t.specialArea ||
    t.deliveryArrangement === "charter" ||
    t.pickupArrangement === "charter"
  )
    return manual("特殊地域・チャーター");
  const pref = destinationPrefecture(t.address || "");
  const zone = zones.find((z) => pref && z[0].split(" ").includes(pref));
  if (!zone) return manual("配送先の都道府県が不明");
  if (t.returnAddress && destinationPrefecture(t.returnAddress) !== pref)
    return manual("集荷先の都道府県が異なるか不明");
  let shared = 0,
    separate = 0;
  for (const name of names) {
    const group = groups.get(name);
    if (!group) return manual("配送料表にない商品");
    if (group === 3) separate += zone[group];
    else shared = Math.max(shared, zone[group]);
  }
  return {
    delivery: (shared + separate) * 1000,
    route:
      pref +
      "・往復" +
      (names.length > 1 ? "（同梱は最高額、クレーンは別途加算）" : ""),
  };
}
export function approvalQuote(
  names: string[],
  dates: Dates,
  transport: TransportInput,
  catalog: Record<string, unknown>,
) {
  if (
    !names.length ||
    names.some((n) => !n.trim()) ||
    !validDate(dates.start) ||
    !validDate(dates.end)
  )
    return;
  const days = calculateUsageDays(dates.start, dates.end),
    excess = oneMonthExcessDays(dates.start, dates.end);
  if (!days || excess === null) return;
  const items = names.map(key);
  const rates = new Map(Object.entries(catalog).map(([n, r]) => [key(n), r]));
  const counts = new Map<string, number>();
  for (const n of items) counts.set(n, (counts.get(n) ?? 0) + 1);
  const pairs = Math.min(counts.get(small) ?? 0, counts.get(large) ?? 0);
  const lines: string[] = [];
  let sum = 0,
    missing = false;
  const price = (name: string, row: PricingRow, count: number) => {
    const amount = calcBestPrice(row, days, excess);
    if (amount === null) {
      missing = true;
      lines.push(name + " は料金未設定");
      return;
    }
    const plans = [
      ["3日", row.d3, Math.max(0, days - 3)],
      ["2週間", row.d14, Math.max(0, days - 14)],
      ["3週間", row.d21, Math.max(0, days - 21)],
      ["1か月", row.month, excess],
    ] as const;
    const plan = plans.find(
      ([, base, d]) =>
        base !== undefined &&
        base + (d ? d * (row.extra ?? NaN) : 0) === amount,
    );
    lines.push(
      name +
        " × " +
        count +
        "　" +
        (plan ? plan[0] + (plan[2] ? "＋延長" + plan[2] + "日" : "") : "") +
        "　" +
        (amount * count).toLocaleString("ja-JP") +
        "円",
    );
    sum += amount * count;
  };
  // ペアは独立した在庫商品ではない。大・小の単品合計とも比較する。
  const pairRate = {
    d3: 140000,
    d14: 210000,
    d21: 280000,
    month: 350000,
    extra: 20000,
  };
  function rate(n: string) {
    try {
      return validateRentalPricing(
        rates.get(n) ?? (n === pair ? pairRate : {}),
      );
    } catch {
      return {};
    }
  }
  if (pairs) {
    const a = calcBestPrice(rate(small), days, excess),
      b = calcBestPrice(rate(large), days, excess);
    if (
      a !== null &&
      b !== null &&
      calcBestPrice(pairRate, days, excess)! < a + b
    ) {
      counts.set(small, counts.get(small)! - pairs);
      counts.set(large, counts.get(large)! - pairs);
      price("スティックキャッチ（大小ペア）", pairRate, pairs);
    }
  }
  for (const [n, count] of counts)
    if (count)
      price(
        n === duck ? "あひるV1（2台1セット）" : names[items.indexOf(n)],
        rate(n),
        n === duck ? Math.ceil(count / 2) : count,
      );
  return {
    days,
    lines,
    rental: missing ? null : sum,
    ...freight(items, dates, transport),
  };
}
