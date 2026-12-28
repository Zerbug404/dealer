// Turns a demo store's catalog into rows: products, prices, buyers and about two months of
// orders, bills, payments and visits. Pure and repeatable: the same `now` gives the same rows.
// Everything is made up. No total is written down anywhere: the app adds up these rows itself.
import { createHash } from "node:crypto";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** Colombo is 5 h 30 min ahead of UTC and has no summer time. */
const colombo = 5.5 * hour;
const days = 66;

/** The same v4-shaped id for the same name, so loading again replaces rows, never adds. */
export function idFor(name) {
  const hex = createHash("md5").update(`dealer-demo:${name}`).digest("hex");
  const shaped = `${hex.slice(0, 12)}4${hex.slice(13, 16)}8${hex.slice(17)}`;
  return shaped.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** A small seeded random source (mulberry32). */
function randomFrom(name) {
  let state = createHash("md5").update(name).digest().readUInt32LE(0);
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (low, high) => low + Math.floor(next() * (high - low + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  return { next, between, pick, chance: (share) => next() < share };
}

/** Businesses that buy from the demo stores. The first is the one a participant plays. */
export const buyers = [
  ["nila", "Nila Stores", "retailer", "Dehiwala"],
  ["harbour", "Harbour View Mini Market", "retailer", "Galle"],
  ["greenleaf", "Greenleaf Grocers", "retailer", "Kurunegala"],
  ["citymobile", "City Mobile Corner", "retailer", "Negombo"],
  ["techfix", "TechFix Repair Centre", "other", "Matara"],
  ["northhardware", "Northern Hardware", "retailer", "Jaffna"],
  ["buildwell", "BuildWell Contractors", "other", "Gampaha"],
  ["lakeside", "Lakeside Guest House", "other", "Nuwara Eliya"],
  ["teacorner", "Tea Corner Cafe", "other", "Colombo"],
  ["bakehouse", "Old Town Bakehouse", "other", "Batticaloa"],
  ["schoolsupply", "Hillside School Supplies", "retailer", "Badulla"],
  ["quickmart", "Quick Mart Express", "retailer", "Panadura"],
].map(([key, name, type, city], index) => ({
  key,
  name,
  type,
  city,
  id: idFor(`buyer:${key}`),
  whatsapp: `+94100200${100 + index}`,
}));

const contacts = {
  nila: "Nila Demo",
  harbour: "Roshan F.",
  greenleaf: "Malini P.",
  citymobile: "Imran S.",
  techfix: "Dilan W.",
  northhardware: "Kumar T.",
  buildwell: "Suresh N.",
  lakeside: "Anne R.",
  teacorner: "Farah M.",
  bakehouse: "Joseph K.",
  schoolsupply: "Nadeesha G.",
  quickmart: "Ruwan J.",
};

const guests = [
  "Amal S.",
  "Bhagya R.",
  "Chathura M.",
  "Dinusha K.",
  "Eshan P.",
  "Fathima N.",
  "Gayan L.",
  "Hiruni D.",
  "Ishara W.",
  "Janaka B.",
  "Kavitha S.",
  "Lahiru T.",
  "Mohamed R.",
  "Niluka H.",
  "Oshan F.",
  "Priya V.",
  "Rizwan A.",
  "Sanduni C.",
  "Tharindu E.",
  "Yasmin J.",
];

/**
 * How each store trades: orders and visits a day, the share of trade orders, and who buys on
 * which list. `asked` waits for an answer; `declined` was refused.
 */
const trade = {
  sunrise: {
    orders: 4.2,
    visits: 19,
    share: 0.6,
    members: { nila: 0, harbour: 0, greenleaf: 0, lakeside: 0, teacorner: 0, quickmart: 0 },
    asked: ["bakehouse"],
    declined: ["techfix"],
  },
  lanka: {
    orders: 3,
    visits: 17,
    share: 0.5,
    members: { citymobile: 0, techfix: 0, quickmart: 0 },
    asked: ["schoolsupply", "harbour"],
    declined: [],
  },
  kandy: { orders: 3.4, visits: 21, share: 0.12, members: {}, asked: [], declined: [] },
  ceylon: {
    orders: 2.4,
    visits: 12,
    share: 0.7,
    members: { nila: 0, northhardware: 0, buildwell: 1, schoolsupply: 2 },
    asked: ["lakeside"],
    declined: [],
  },
  packright: {
    orders: 2.1,
    visits: 10,
    share: 0.65,
    members: { teacorner: 0, bakehouse: 0, greenleaf: 0 },
    asked: ["nila", "quickmart"],
    declined: [],
  },
  haction: {
    orders: 0.55,
    visits: 7,
    share: 0.3,
    members: { harbour: 0 },
    asked: ["teacorner"],
    declined: [],
  },
};

const notes = [
  "Please call before you deliver.",
  "Deliver to the back entrance.",
  "Can we have this by Friday?",
  "Same as last time, please.",
  "Please pack the fragile items separately.",
];
const sellerNotes = [
  "Customer asked for an invoice in the shop's name.",
  "Driver will call on the way.",
  "Keep one carton aside for next week.",
];

const cents = (rupees) => Math.round(rupees * 100);
/** As takePercentOff in src/lib/money.ts and app.submit_order. */
const lessPercent = (price, basisPoints) =>
  Math.floor((price * (10_000 - basisPoints) + 5_000) / 10_000);
const iso = (time) => new Date(time).toISOString();
const localHour = (time) => new Date(time + colombo).getUTCHours();
const localDate = (time) => new Date(time + colombo).toISOString().slice(0, 10);

function buyerRow(buyer, now) {
  const created = iso(now - 300 * day);
  return {
    id: buyer.id,
    slug: `demo-buyer-${buyer.key}`,
    name: buyer.name,
    legal_name: null,
    business_type: buyer.type,
    city: buyer.city,
    address: `Example address, ${buyer.city}`,
    whatsapp: buyer.whatsapp,
    description: null,
    logo_path: null,
    next_order_no: 1,
    next_bill_no: 1,
    created_at: created,
    updated_at: created,
    settings: {},
    store_state: "none",
    demo: "master",
  };
}

/** Every buyer's row in `businesses`. */
export const buyerRows = (now) => buyers.map((buyer) => buyerRow(buyer, now));

/** Rows of one store, by table, in the order they can be inserted. Nothing is later than `now`. */
export function storeRows(store, now) {
  const random = randomFrom(store.key);
  const plan = trade[store.key];
  const business = idFor(`store:${store.key}`);
  const slug = `demo-${store.key}`;
  const created = now - 200 * day;
  const make = (table, name, row) => ({
    id: idFor(`${store.key}:${table}:${name}`),
    business_id: business,
    ...row,
  });
  const stamps = (time) => ({ created_at: iso(time), updated_at: iso(time) });

  const priceLists = [
    make("list", "retail", {
      name: "Retail",
      label: "Retail",
      is_retail: true,
      show_retail_strike: false,
      percent_off_bp: null,
      ...stamps(created),
    }),
    ...store.lists.map(([name, label, percent, strike], index) =>
      make("list", index, {
        name,
        label,
        is_retail: false,
        show_retail_strike: strike,
        percent_off_bp: percent,
        ...stamps(created + (index + 1) * hour),
      }),
    ),
  ];
  const lists = priceLists.slice(1);

  const firstPhoto = (key) => store.products.find((product) => product[3] === key)[0];
  const categories = store.categories.map(([key, name], position) =>
    make("category", key, {
      name,
      slug: name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
      image_path: `demo/${store.key}/${firstPhoto(key)}.webp`,
      position,
      ...stamps(created),
    }),
  );
  const categoryId = new Map(store.categories.map(([key], index) => [key, categories[index].id]));

  const products = [];
  const variants = [];
  const prices = [];
  const sellable = [];
  store.products.forEach(([key, name, brand, category, sku, price, unit, extra, text], index) => {
    // The last ones added come first under New arrivals; the ones tagged New are the newest.
    const added = extra.tag ? now - (6 + index / 10) * day : created + index * hour;
    const product = make("product", key, {
      category_id: categoryId.get(category),
      name,
      description: text,
      brand,
      tag: extra.tag ?? "",
      unit,
      pack_size: extra.pack ?? 1,
      min_order_qty: extra.min ?? 1,
      option_names: extra.options?.names ?? [],
      images: [`demo/${store.key}/${key}.webp`],
      status: "active",
      featured: extra.featured ?? false,
      ...stamps(added),
    });
    products.push(product);
    const choices = extra.options?.values ?? [[[], 0]];
    choices.forEach(([values, more, out], position) => {
      const pack = extra.pack ?? 1;
      const tracked = store.delivery !== null;
      const low = tracked ? pack * 5 : null;
      const stock = !tracked
        ? null
        : out || extra.stock === "out"
          ? 0
          : extra.stock === "low"
            ? pack * 3
            : pack * random.between(12, 90);
      const variant = make("variant", `${key}:${position}`, {
        product_id: product.id,
        sku: choices.length > 1 ? `${sku}-${position + 1}` : sku,
        barcode: "",
        options: Object.fromEntries(values.map((value, at) => [extra.options.names[at], value])),
        retail_price: cents(price + more),
        stock_qty: stock,
        low_stock_level: low,
        position,
        ...stamps(added),
      });
      variants.push(variant);
      // A few prices are typed in by hand, below the list's percentage.
      lists.forEach((list, at) => {
        if (at === 0 && extra.featured && position === 0) {
          const special = lessPercent(variant.retail_price, list.percent_off_bp + 300);
          prices.push(
            make("price", `${key}:${position}:${at}`, {
              price_list_id: list.id,
              variant_id: variant.id,
              price: special - (special % 500),
              ...stamps(created + 2 * day),
            }),
          );
        }
      });
      if (stock !== 0) {
        sellable.push({ product, variant, weight: (extra.featured ? 3 : 1) / choices.length });
      }
    });
  });
  const entered = new Map(
    prices.map((row) => [`${row.price_list_id}:${row.variant_id}`, row.price]),
  );
  const priceFor = (variant, list) =>
    list
      ? (entered.get(`${list.id}:${variant.id}`) ??
        lessPercent(variant.retail_price, list.percent_off_bp))
      : variant.retail_price;

  const tradeAccess = [];
  for (const [key, listAt] of Object.entries(plan.members)) {
    const asked = now - random.between(95, 180) * day;
    tradeAccess.push(
      make("access", key, {
        buyer_business_id: idFor(`buyer:${key}`),
        price_list_id: lists[listAt].id,
        status: "approved",
        message: "We would like your trade prices for our shop.",
        requested_at: iso(asked),
        decided_at: iso(asked + 5 * hour),
        created_at: iso(asked),
        updated_at: iso(asked + 5 * hour),
      }),
    );
  }
  plan.asked.forEach((key, index) => {
    const asked = now - (index * 26 + 7) * hour;
    tradeAccess.push(
      make("access", key, {
        buyer_business_id: idFor(`buyer:${key}`),
        price_list_id: null,
        status: "requested",
        message:
          index === 0
            ? "We buy every month and would like to see your trade prices."
            : "Our shop opened this year. Can we get trade prices?",
        requested_at: iso(asked),
        decided_at: null,
        ...stamps(asked),
      }),
    );
  });
  for (const key of plan.declined) {
    const asked = now - 40 * day;
    tradeAccess.push(
      make("access", key, {
        buyer_business_id: idFor(`buyer:${key}`),
        price_list_id: null,
        status: "declined",
        message: "Please add us.",
        requested_at: iso(asked),
        decided_at: iso(asked + day),
        created_at: iso(asked),
        updated_at: iso(asked + day),
      }),
    );
  }

  // Orders ---------------------------------------------------------------------------------
  const events = [];
  const event = (session, kind, time, product = null) => {
    if (time > now) return;
    events.push(
      make("event", events.length, {
        session_id: session,
        kind,
        product_id: product,
        occurred_at: iso(time),
      }),
    );
  };
  const totalWeight = sellable.reduce((sum, item) => sum + item.weight, 0);
  const anyItem = () => {
    let at = random.next() * totalWeight;
    return sellable.find((item) => (at -= item.weight) <= 0) ?? sellable[0];
  };
  /** Quieter on Sundays, busier each week, during the day in Colombo. */
  const timesOf = (perDay) => {
    const times = [];
    for (let back = days; back >= 0; back -= 1) {
      const start = Math.floor((now + colombo) / day) * day - colombo - back * day;
      const weekday = new Date(start + colombo).getUTCDay();
      const mean =
        perDay *
        (weekday === 0 ? 0.35 : weekday === 6 ? 0.8 : 1.15) *
        (0.82 + (0.36 * (days - back)) / days);
      const count = Math.floor(mean) + (random.chance(mean % 1) ? 1 : 0);
      for (let n = 0; n < count; n += 1) {
        times.push(start + (8 + 12.5 * ((random.next() + random.next()) / 2)) * hour);
      }
    }
    return times.filter((time) => time <= now - 10 * minute).sort((a, b) => a - b);
  };

  const visitTo = (time, items, submitted) => {
    const session = idFor(`${store.key}:session:${events.length}:${time}`);
    let at = time - random.between(4, 16) * minute;
    event(session, "visit", at);
    for (const item of items) event(session, "product_view", (at += 25_000), item.product.id);
    if (submitted || random.chance(0.22)) {
      for (const item of submitted ? items : items.slice(0, 1)) {
        event(session, "add_to_cart", (at += 9_000), item.product.id);
      }
      if (submitted || random.chance(0.35)) event(session, "checkout_started", (at += 30_000));
    }
    if (submitted) event(session, "order_submitted", time);
    return session;
  };

  const orders = [];
  const orderItems = [];
  const activity = [];
  const drafts = [];
  const log = (order, kind, time, details = {}) =>
    activity.push(
      make("activity", activity.length, { order_id: order, kind, details, created_at: iso(time) }),
    );
  const members = Object.keys(plan.members);
  let number = 1200;
  for (const time of timesOf(plan.orders)) {
    number += 1;
    const age = (now - time) / day;
    const isTrade = random.chance(plan.share);
    // Without trade lists, a few shops still order at Retail.
    const buyerKey = isTrade
      ? random.pick(members.length > 0 ? members : ["nila", "lakeside"])
      : null;
    const list = buyerKey && members.length > 0 ? lists[plan.members[buyerKey]] : null;
    const guest = random.between(0, guests.length - 1);
    const items = new Map();
    const wanted = random.between(isTrade ? 3 : 1, isTrade ? 7 : 3);
    for (let n = 0; n < wanted * 2 && items.size < wanted; n += 1) {
      const item = anyItem();
      if (![...items.values()].some((other) => other.product.id === item.product.id)) {
        items.set(item.variant.id, item);
      }
    }
    const lines = [...items.values()].map((item) => {
      const { pack_size: pack, min_order_qty: least } = item.product;
      const cheap = item.variant.retail_price < 300_000;
      const packs = isTrade ? random.between(1, cheap ? 4 : 2) : random.between(1, cheap ? 2 : 1);
      const quantity = Math.max(packs, Math.ceil(least / pack)) * pack;
      const price = priceFor(item.variant, list);
      return { item, quantity, price, total: price * quantity };
    });
    const session = visitTo(time, [...items.values()], true);
    const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
    const delivered = store.delivery !== null && random.chance(isTrade ? 0.8 : 0.55);
    const freeOver = store.delivery?.freeOver;
    const fee =
      delivered && !(freeOver && subtotal >= cents(freeOver)) ? cents(store.delivery.fee) : 0;
    const discount =
      isTrade && random.chance(0.12) ? Math.floor((subtotal * 0.03) / 10_000) * 10_000 : 0;

    const roll = random.next();
    let status = "completed";
    if (roll < 0.045) status = "declined";
    else if (roll < 0.085) status = "cancelled";
    else if (age < 1.2 ? roll < 0.72 : age < 2.5 ? roll < 0.3 : false) status = "pending";
    else if (age < 5 || roll > 0.955) status = "confirmed";
    let answered = time + random.between(12, 200) * minute;
    if (localHour(answered) >= 19 || localHour(answered) < 8) answered += 12 * hour;
    if (status !== "pending" && answered > now - 5 * minute) status = "pending";
    let finished = answered + random.between(20, 70) * hour;
    if (status === "completed" && finished > now) status = "confirmed";
    const sold = status === "confirmed" || status === "completed";

    const buyer = buyers.find((entry) => entry.key === buyerKey);
    const city = buyer?.city ?? random.pick(["Colombo", "Kandy", "Galle", "Negombo", "Kurunegala"]);
    const last = status === "completed" ? finished : status === "pending" ? time : answered;
    const order = make("order", number, {
      buyer_business_id: buyer?.id ?? null,
      number,
      number_prefix: store.prefix,
      token: createHash("sha256").update(`dealer-demo:${store.key}:${number}`).digest("base64url"),
      status,
      source: buyer ? "business" : "guest",
      customer_name: buyer ? contacts[buyer.key] : guests[guest],
      customer_phone: buyer ? buyer.whatsapp.slice(1) : `94100300${100 + guest}`,
      shop_name: buyer?.name ?? null,
      delivery_method: delivered ? "delivery" : "pickup",
      delivery_address: delivered ? `Example address, ${city}` : null,
      note: random.chance(0.18) ? random.pick(notes) : null,
      store_name: store.name,
      price_list_name: list?.name ?? "Retail",
      price_list_label: list?.label ?? "Retail",
      trade: list !== null,
      subtotal,
      delivery_fee: fee,
      discount: sold ? discount : 0,
      total: subtotal + fee - (sold ? discount : 0),
      currency: "LKR",
      decline_reason: status === "declined" ? "We ran out of one of the items." : null,
      cancel_reason: status === "cancelled" ? "The customer changed the plan." : null,
      session_id: session,
      submitted_at: iso(time),
      confirmed_at: sold ? iso(answered) : null,
      completed_at: status === "completed" ? iso(finished) : null,
      declined_at: status === "declined" ? iso(answered) : null,
      cancelled_at: status === "cancelled" ? iso(answered) : null,
      created_at: iso(time),
      updated_at: iso(last),
    });
    orders.push(order);
    lines.forEach(({ item, quantity, price, total }, position) =>
      orderItems.push(
        make("line", `${number}:${position}`, {
          order_id: order.id,
          variant_id: item.variant.id,
          product_name: item.product.name,
          variant_label: item.product.option_names
            .map((option) => `${option}: ${item.variant.options[option]}`)
            .join(", "),
          sku: item.variant.sku,
          unit_price: price,
          quantity,
          line_total: total,
          position: position + 1,
          unit: item.product.unit,
          ...stamps(time),
        }),
      ),
    );
    log(order.id, "created", time);
    if (sold && discount > 0) log(order.id, "discount", answered - 3 * minute, { to: discount });
    if (sold && random.chance(0.12)) {
      log(order.id, "note", answered - minute, { text: random.pick(sellerNotes) });
    }
    if (status !== "pending") {
      const reason = order.decline_reason ?? order.cancel_reason;
      log(order.id, sold ? "confirmed" : status, answered, reason ? { reason } : {});
    }
    if (sold) event(session, "order_confirmed", answered);
    if (status === "completed") log(order.id, "completed", finished);
    if (sold && (status === "completed" || random.chance(0.85))) {
      drafts.push({
        order,
        lines,
        issued: Math.min(answered + 6 * minute, now),
        finished,
        isTrade,
      });
    }
  }

  // Bills are numbered in the order they were issued, without gaps, as app.issue_bill does.
  const bills = [];
  const billItems = [];
  const payments = [];
  drafts.sort((a, b) => a.issued - b.issued);
  let billNumber = 800;
  for (const { order, lines, issued, finished, isTrade } of drafts) {
    billNumber += 1;
    const taxable = order.total;
    const vat = Math.floor((taxable * store.billing.vatBp + 5_000) / 10_000);
    const total = taxable + vat;
    const pays = [];
    if (order.status === "completed" || random.chance(0.2)) {
      const due = isTrade
        ? finished + random.between(1, 26) * day
        : Math.min(finished, issued + 3 * day);
      if (isTrade && random.chance(0.25)) {
        const half = Math.floor(total / 200_00) * 100_00;
        if (half > 0) pays.push([issued + 2 * day, half], [due + 2 * day, total - half]);
        else pays.push([due, total]);
      } else pays.push([due, total]);
    }
    const paid = pays.filter(([time]) => time <= now);
    const bill = make("bill", billNumber, {
      order_id: order.id,
      order_number: order.number,
      order_prefix: order.number_prefix,
      number: billNumber,
      number_prefix: store.prefix,
      label: store.billing.label,
      issued_at: iso(issued),
      seller: {
        name: store.name,
        address: store.address,
        phone: store.whatsapp,
        ...(store.billing.vatBp ? { vatNumber: store.billing.vatNumber } : {}),
      },
      buyer: {
        name: order.customer_name,
        phone: order.customer_phone,
        ...(order.shop_name ? { shop: order.shop_name } : {}),
        ...(order.delivery_address ? { address: order.delivery_address } : {}),
      },
      footer: store.billing.footer,
      currency: "LKR",
      vat_rate_bp: store.billing.vatBp,
      subtotal: order.subtotal,
      discount: order.discount,
      delivery_fee: order.delivery_fee,
      vat,
      total,
      paid_total: paid.reduce((sum, [, amount]) => sum + amount, 0),
      ...stamps(issued),
    });
    bills.push(bill);
    lines.forEach(({ item, quantity, price, total: line }, position) => {
      const { product_name, variant_label, sku, unit } = orderItems.find(
        (row) => row.order_id === order.id && row.variant_id === item.variant.id,
      );
      billItems.push(
        make("bill-line", `${billNumber}:${position}`, {
          bill_id: bill.id,
          position: position + 1,
          product_name,
          variant_label,
          sku,
          unit_price: price,
          quantity,
          line_total: line,
          unit,
          created_at: iso(issued),
        }),
      );
    });
    log(order.id, "bill", issued, { number: billNumber, prefix: store.prefix });
    paid.forEach(([time, amount], index) => {
      const method = random.pick(
        isTrade ? ["bank_transfer", "bank_transfer", "cash"] : ["cash", "card", "bank_transfer"],
      );
      payments.push(
        make("payment", `${billNumber}:${index}`, {
          bill_id: bill.id,
          amount,
          method,
          paid_on: localDate(time),
          reference: method === "bank_transfer" ? `DEMO-${billNumber}-${index + 1}` : null,
          ...stamps(time),
        }),
      );
      log(order.id, "payment", time, { amount, method });
    });
  }

  // Everyone who looked and did not order.
  for (const time of timesOf(plan.visits)) {
    const seen = random.chance(0.68) ? random.between(1, 3) : 0;
    visitTo(time, Array.from({ length: seen }, anyItem), false);
  }

  const settings = {
    storefront: {
      accent: store.accent,
      announcement: store.announcement,
      sections: [
        { kind: "categories", enabled: true },
        { kind: "featured", enabled: true },
        { kind: "new_arrivals", enabled: true },
      ],
      banners: {
        enabled: true,
        slides: store.banners.map(([head, line, label, go], index) => ({
          path: `demo/${store.key}/banner-${index + 1}.webp`,
          phonePath: `demo/${store.key}/banner-${index + 1}-phone.webp`,
          alt: `${head}. ${line}`.slice(0, 120),
          link:
            go === "all"
              ? `/${slug}/products`
              : `/${slug}/products?category=${categories.find((row) => row.id === categoryId.get(go)).slug}`,
          label,
        })),
      },
    },
    checkout: {
      orderPrefix: store.prefix,
      pickup: true,
      delivery: store.delivery !== null,
      deliveryFee: store.delivery ? cents(store.delivery.fee) : 0,
      freeDeliveryOver: store.delivery?.freeOver ? cents(store.delivery.freeOver) : null,
    },
    billing: {
      invoiceLabel: store.billing.label,
      vat: {
        enabled: store.billing.vatBp > 0,
        rateBp: store.billing.vatBp || 1800,
        number: store.billing.vatNumber,
      },
      footer: store.billing.footer,
    },
  };

  return {
    businesses: [
      {
        id: business,
        slug,
        name: store.name,
        legal_name: null,
        business_type: store.type,
        city: store.city,
        address: store.address,
        whatsapp: store.whatsapp,
        description: store.description,
        logo_path: `demo/${store.key}/logo.png`,
        next_order_no: number + 1,
        next_bill_no: billNumber + 1,
        ...stamps(created),
        settings,
        store_state: "closed",
        demo: "master",
      },
    ],
    price_lists: priceLists,
    categories,
    products,
    product_variants: variants,
    prices,
    trade_access: tradeAccess,
    orders,
    order_items: orderItems,
    order_activity: activity,
    bills,
    bill_items: billItems,
    payments,
    analytics_events: events,
  };
}
