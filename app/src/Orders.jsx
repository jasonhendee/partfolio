// Orders: recording or editing one order and the parts it covers, and the list of a project's orders
// with links to track each shipment.
import {
  Alert,
  Anchor,
  Box,
  Button,
  Checkbox,
  CloseButton,
  Collapse,
  FocusTrap,
  Group,
  Input,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronRight,
  IconPackage,
  IconReceipt,
  IconSearch,
  IconTruckDelivery,
} from "@tabler/icons-react";
import { useState } from "react";
import {
  allParts,
  arrivesBy,
  listings,
  newId,
  orderDelivery,
  orderEstimate,
  orderedParts,
  round,
} from "../../lib/partfolio.mjs";
import { trackingLinks } from "../../lib/tracking.mjs";
import { Day, day, dayRange, fullDay, parseMoney, partMatcher, today } from "./format.js";
import { DateField } from "./Columns.jsx";
import { SidePanel, openDialog } from "./Dialog.jsx";
import { TodayBadge, askConfirm, notify, usePhone } from "./ui.jsx";

// Parts that can go in an order at this shop: priced there and not in another order.
export function orderableParts(g, shop, order) {
  const ordered = orderedParts(g.orders);
  const inOrder = new Set(order?.items.map((i) => i.part));
  return allParts(g.project).filter(
    (p) =>
      inOrder.has(p.id) ||
      (p.qty > 0 && p.prices?.[shop] && !ordered.has(p.id)),
  );
}

// One order line from a part's current price there: listings bought, and a set's size when it is one.
const newLine = (part, shop) => {
  const price = part.prices[shop];
  return {
    part: part.id,
    qty: listings(part.qty, price),
    price: price.price,
    ...(price.pack ? { pack: price.pack } : {}),
  };
};

const LineText = ({ line, g }) => (
  <>
    {line.qty} × {line.pack ? `set of ${line.pack} at ` : ""}
    {g.$(line.price)}
  </>
);

let seq = 0;
// `part`, for a new order, is the row it was recorded from: the only one ticked, even when it is cheaper elsewhere.
export function openOrderForm(g, shop, order, part) {
  const modalId = `order-${++seq}`;
  openDialog("page", {
    modalId,
    icon: IconReceipt,
    title: order
      ? `${g.shops[shop].name} order`
      : `Record an order at ${g.shops[shop].name}`,
    children: (
      <OrderForm
        g={g}
        shop={shop}
        order={order}
        part={part}
        close={() => modals.close(modalId)}
      />
    ),
  });
}

// The same day for every one of `days`, or '' when they differ or there are none.
const together = (days) => (new Set(days).size === 1 ? days[0] : "");

// Only an international order pays duties; a domestic one may still have fees.
const feesLabel = (shop) => (shop?.international ? "Duties and fees" : "Fees");
const amounts = (shop) => [
  ["shipping", "Shipping"],
  ["tax", "Tax"],
  ["fees", feesLabel(shop)],
];

function OrderForm({ g, shop, order, part, close }) {
  const candidates = orderableParts(g, shop, order);
  // A new order recorded from a row starts with just that row; from the shop's menu, with every row cheapest there.
  const [picked, setPicked] = useState(() => {
    if (order) return order.items.map((i) => i.part);
    if (part) return [part.id];
    return g.result.shops[shop]?.parts ?? [];
  });
  // A field the owner has not typed in follows the parts picked; null means "work it out".
  const [v, setV] = useState(() =>
    order
      ? {
          order: order.order ?? "",
          date: order.date,
          expected: together(order.items.map((i) => i.expected ?? "")),
          received: together(order.items.map((i) => i.received ?? "")),
          tracking: order.tracking ?? "",
          shipping: String(order.shipping ?? 0),
          tax: String(order.tax ?? 0),
          fees: String(order.fees ?? 0),
          total: String(order.total ?? 0),
        }
      : {
          order: "",
          date: today(),
          expected: null,
          received: "",
          tracking: "",
          shipping: String(g.project.shipping?.[shop] ?? 0),
          tax: null,
          fees: null,
          total: null,
        },
  );
  // Each part's Expected date, by part id, once the owner picks one for it.
  const [due, setDue] = useState(() =>
    Object.fromEntries(
      (order?.items ?? []).map((i) => [i.part, i.expected ?? ""]),
    ),
  );
  // Whether parts come on different days: null follows the dates, true or false once the owner says.
  const [dueSplitOn, setDueSplit] = useState(() =>
    order &&
    order.items.length > 1 &&
    !together(order.items.map((i) => i.expected ?? "")) &&
    order.items.some((i) => i.expected)
      ? true
      : null,
  );
  // Each part has its own received date, by part id. One date for the order gives every part that day.
  const [splitOn, setSplit] = useState(
    () => new Set((order?.items ?? []).map((i) => i.received ?? "")).size > 1,
  );
  const [got, setGot] = useState(() =>
    Object.fromEntries(
      (order?.items ?? []).map((i) => [i.part, i.received ?? ""]),
    ),
  );
  // A single part can't come separately, so it takes the order's day.
  const split = splitOn && picked.length > 1;
  // Lines keep the grid's order, whatever order they were ticked in.
  const place = (id) => candidates.findIndex((p) => p.id === id);
  const lines = [...picked]
    .sort((a, b) => place(a) - place(b))
    .map(
      (id) =>
        order?.items.find((i) => i.part === id) ??
        newLine(
          candidates.find((p) => p.id === id),
          shop,
        ),
    );
  // Parts this placed order had that are now unticked, such as one the shop cancelled.
  const dropped = (order?.items ?? [])
    .filter((i) => !picked.includes(i.part))
    .map((i) => candidates.find((p) => p.id === i.part) ?? { name: i.part });
  const subtotal = round(lines.reduce((s, l) => s + l.qty * l.price, 0));
  const estimate = orderEstimate(
    g.settings,
    g.shops,
    shop,
    candidates.filter((p) => picked.includes(p.id)),
    Number(String(v.shipping).replace(/[$,]/g, "")) || 0,
  );
  const shown = {
    ...v,
    tax: v.tax ?? String(estimate.tax),
    fees: v.fees ?? String(estimate.fees),
  };
  const amount = (key) => Number(String(shown[key]).replace(/[$,]/g, "")) || 0;
  shown.total =
    v.total ??
    String(
      round(subtotal + amount("shipping") + amount("tax") + amount("fees")),
    );
  const field = (name, label, { key, ...props } = {}) => (
    <TextInput
      key={key}
      name={name}
      label={label}
      value={shown[name]}
      onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })}
      {...props}
    />
  );
  const date = (name, label, props) => (
    <DateField
      name={name}
      label={label}
      value={shown[name]}
      onChange={(day) => setV({ ...v, [name]: day })}
      data-date={name}
      {...props}
    />
  );

  // When each part should come: the day picked for it, else its line's date in this order, else the
  // order date plus the days its price says it takes to arrive.
  const partOf = (id) => candidates.find((p) => p.id === id);
  const arrives = (p) =>
    p ? (arrivesBy(p.prices?.[shop], shown.date) ?? "") : "";
  const dueOf = (id) =>
    id in due
      ? due[id]
      : (order?.items.find((i) => i.part === id)?.expected ??
        arrives(partOf(id)));
  const dueDays = picked.map(dueOf);
  shown.expected = v.expected ?? together(dueDays);
  // Parts that should come on different days each get a date; a single part takes the order's.
  const dueSplit =
    (dueSplitOn ?? new Set(dueDays).size > 1) && picked.length > 1;

  const save = async (e) => {
    e.preventDefault();
    if (!lines.length)
      return notify(`Tick at least one ${g.term.word} for this order.`);
    const ok = await g.editOrders((all) => {
      const id = order?.id ?? newId(Object.keys(all));
      // An order can hold other projects' parts too; this form only changes this project's.
      const others = (all[id]?.items ?? []).filter((i) => i.project !== g.ref);
      const next = {
        shop,
        date: shown.date,
        // When the order was entered, so orders placed the same day keep the order they were placed in.
        created: order ? order.created : new Date().toISOString(),
        order: shown.order.trim() || undefined,
        tracking: shown.tracking.trim() || undefined,
        items: [
          ...others,
          ...lines.map(({ received, expected, ...line }) => ({
            project: g.ref,
            ...line,
            expected:
              (dueSplit ? dueOf(line.part) : shown.expected) || undefined,
            received: (split ? got[line.part] : shown.received) || undefined,
          })),
        ],
        shipping: parseMoney(shown.shipping) ?? 0,
        tax: parseMoney(shown.tax) ?? 0,
        fees: parseMoney(shown.fees) ?? 0,
        total: parseMoney(shown.total) ?? 0,
      };
      all[id] = JSON.parse(JSON.stringify(next));
    });
    if (ok) close();
  };

  const remove = async () => {
    const others = order.shared
      ? " It also has rows in other projects, and they go back to their buy lists too."
      : "";
    if (
      !(await askConfirm(
        "Delete order",
        `Delete this ${g.shops[shop]?.name ?? shop} order? Its ${g.term.words} go back to the buy list.${others}`,
        "Delete",
      ))
    )
      return;
    if (await g.editOrders((all) => void delete all[order.id])) close();
  };

  const phone = usePhone();
  // Each date column: a fixed width beside the names, or half the line under them on a phone.
  const dateWidth = phone ? { style: { flex: 1, minWidth: 0 } } : { w: 136 };
  const buttons = (
    <>
      <Button variant="default" onClick={close}>
        Cancel
      </Button>
      <Button type="submit" data-submit>
        {order ? "Save order" : "Record order"}
      </Button>
    </>
  );
  const deleteButton = (
    <Button variant="subtle" color="red" onClick={remove} data-delete-order>
      Delete order
    </Button>
  );

  return (
    <form onSubmit={save} data-order-form>
      {/* Opening an order focuses nothing, so no field opens its calendar or keyboard on its own. */}
      <FocusTrap.InitialFocus />
      <Stack gap="sm">
        <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="sm">
          {date("date", "Ordered", { required: true, clearable: false })}
          <Stack gap={6}>
            {dueSplit ? (
              <TextInput
                label="Expected"
                value={`${g.term.one} by ${g.term.word}, below`}
                disabled
              />
            ) : (
              date("expected", "Expected")
            )}
            {picked.length > 1 ? (
              <Checkbox
                size="xs"
                label="Different days"
                checked={dueSplit}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  // Switching on starts every part at the day it shows; switching off keeps the last day for them all.
                  if (on)
                    setDue(
                      Object.fromEntries(
                        picked.map((id) => [
                          id,
                          dueSplit ? dueOf(id) : shown.expected,
                        ]),
                      ),
                    );
                  else
                    setV({
                      ...v,
                      expected: dueDays.filter(Boolean).sort().at(-1) ?? "",
                    });
                  setDueSplit(on);
                }}
                data-due-split
              />
            ) : null}
          </Stack>
          <Stack gap={6}>
            {split ? (
              <TextInput
                label="Received"
                value={`${g.term.one} by ${g.term.word}, below`}
                disabled
              />
            ) : (
              date("received", "Received")
            )}
            {picked.length > 1 ? (
              <Checkbox
                size="xs"
                label="Different days"
                checked={split}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  // Switching on starts every part at the order's day; switching off keeps the last day as the order's.
                  if (on)
                    setGot(
                      Object.fromEntries(
                        picked.map((id) => [
                          id,
                          got[id] || shown.received || "",
                        ]),
                      ),
                    );
                  else {
                    const days = picked.map((id) => got[id]).filter(Boolean);
                    setV({
                      ...v,
                      received:
                        days.length === picked.length ? days.sort().at(-1) : "",
                    });
                  }
                  setSplit(on);
                }}
                data-split
              />
            ) : null}
          </Stack>
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {field("order", "Order number")}
          {field("tracking", "Tracking numbers", {
            placeholder: "One or more, separated by spaces",
            description: <TrackingLinks text={shown.tracking} />,
            inputWrapperOrder: ["label", "input", "description"],
          })}
        </SimpleGrid>
        <div>
          {/* The two columns of dates beside the ticked rows get their names above them. On a phone, the
              dates sit on their own line under each name, the columns lined up with the names. */}
          <Group
            justify="space-between"
            wrap={phone ? "wrap" : "nowrap"}
            gap={phone ? 4 : "sm"}
            align="flex-end"
          >
            <Input.Label>{`${g.term.many} in this order`}</Input.Label>
            {picked.length ? (
              <Group
                gap={6}
                wrap="nowrap"
                w={phone ? "100%" : undefined}
                pl={phone ? DATE_INDENT : 0}
                style={{ flex: "none" }}
                data-order-date-heads
              >
                <Text size="xs" fw={600} c="dimmed" {...dateWidth} pl={2}>
                  Expected
                </Text>
                <Text size="xs" fw={600} c="dimmed" {...dateWidth} pl={2}>
                  Received
                </Text>
              </Group>
            ) : null}
          </Group>
          <Stack gap={6} mt={6}>
            {candidates.length ? null : (
              <Text size="sm" c="dimmed">
                No {g.term.words} are priced at this shop and still to order.
              </Text>
            )}
            {g.project.sections.map((section, si) => {
              const parts = candidates.filter((p) => section.parts.includes(p));
              const ids = parts.map((p) => p.id);
              const all = ids.every((id) => picked.includes(id));
              return parts.length ? (
                <Stack key={si} gap={6} data-order-section={section.name}>
                  {/* Ticks or clears every row in the section. A gray band, like the grid's section rows, sets it apart from the rows. */}
                  <Box
                    bg="gray.1"
                    mx={-8}
                    px={8}
                    py={6}
                    mt={4}
                    style={{ borderRadius: "var(--mantine-radius-sm)" }}
                    data-order-band
                  >
                    <Checkbox
                      checked={all}
                      indeterminate={
                        !all && ids.some((id) => picked.includes(id))
                      }
                      onChange={() =>
                        setPicked(
                          all
                            ? picked.filter((id) => !ids.includes(id))
                            : [
                                ...picked,
                                ...ids.filter((id) => !picked.includes(id)),
                              ],
                        )
                      }
                      aria-label={`All of ${section.name}`}
                      label={
                        <Text span size="xs" fw={600} c="dimmed" tt="uppercase">
                          {section.name}
                        </Text>
                      }
                      data-order-all={section.name}
                    />
                  </Box>
                  {parts.map((p) => {
                    const line =
                      order?.items.find((i) => i.part === p.id) ??
                      newLine(p, shop);
                    // Every ticked row has its Expected and Received dates beside it, in the same two
                    // columns whatever the order, and cuts its name short rather than wrapping.
                    const dated = picked.includes(p.id);
                    // Beside the name on a wide screen, cut short rather than wrapping; under it on a phone.
                    const short = dated && !phone;
                    // A date the whole order shares, to read here and change in its box above. A dash when there is none yet.
                    const fixed = (date, data) => (
                      <Text
                        size="xs"
                        {...dateWidth}
                        pl={11}
                        c={date ? undefined : "dimmed"}
                        className="nowrap"
                        title={
                          date ? "The same for the whole order" : undefined
                        }
                        {...data}
                      >
                        {date ? Day(date) : "–"}
                      </Text>
                    );
                    const dates = dated ? (
                      <Group
                        gap={6}
                        wrap="nowrap"
                        pl={phone ? DATE_INDENT : 0}
                        style={{ flex: "none" }}
                      >
                        {dueSplit ? (
                          <DateField
                            size="xs"
                            {...dateWidth}
                            aria-label={`${p.name} expected`}
                            placeholder="Expected"
                            value={dueOf(p.id)}
                            onChange={(day) => setDue({ ...due, [p.id]: day })}
                            data-item-expected={p.id}
                          />
                        ) : (
                          fixed(shown.expected, {
                            "data-item-expected-fixed": p.id,
                          })
                        )}
                        {split ? (
                          <DateField
                            size="xs"
                            {...dateWidth}
                            aria-label={`${p.name} received`}
                            placeholder="Received"
                            value={got[p.id] ?? ""}
                            onChange={(day) => setGot({ ...got, [p.id]: day })}
                            data-item-received={p.id}
                          />
                        ) : (
                          fixed(shown.received, {
                            "data-item-received-fixed": p.id,
                          })
                        )}
                      </Group>
                    ) : null;
                    return (
                      <Stack key={p.id} gap={4}>
                        <Group justify="space-between" wrap="nowrap" gap="sm">
                          <Checkbox
                            value={p.id}
                            name="part"
                            checked={picked.includes(p.id)}
                            onChange={() =>
                              setPicked(
                                picked.includes(p.id)
                                  ? picked.filter((id) => id !== p.id)
                                  : [...picked, p.id],
                              )
                            }
                            styles={
                              short
                                ? {
                                    root: { minWidth: 0 },
                                    body: { minWidth: 0 },
                                    labelWrapper: { minWidth: 0 },
                                  }
                                : undefined
                            }
                            label={
                              <Group gap="xs" wrap="nowrap">
                                <Text
                                  span
                                  inherit
                                  truncate={short}
                                  title={short ? p.name : undefined}
                                >
                                  {p.name}
                                </Text>
                                <Text
                                  span
                                  size="xs"
                                  c="dimmed"
                                  className="nowrap"
                                  style={{ flex: "none" }}
                                >
                                  <LineText line={line} g={g} />
                                </Text>
                              </Group>
                            }
                          />
                          {phone ? null : dates}
                        </Group>
                        {phone ? dates : null}
                      </Stack>
                    );
                  })}
                </Stack>
              ) : null;
            })}
          </Stack>
        </div>
        {dropped.length ? (
          <Alert
            color="warn"
            variant="light"
            p="xs"
            icon={<IconAlertTriangle size={18} />}
            data-dropped
          >
            <Text size="sm">
              {picked.length
                ? `${dropped.map((p) => p.name).join(", ")} ${dropped.length === 1 ? "goes" : "go"} back on your buy list when you save. Lower the total if you were refunded.`
                : `This order would have no ${g.term.words}. If it was cancelled, delete the order instead.`}
            </Text>
          </Alert>
        ) : null}
        <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
          {amounts(g.shops[shop]).map(([key, label]) =>
            field(key, label, { key, inputMode: "decimal" }),
          )}
          {field("total", "Total charged", { inputMode: "decimal" })}
        </SimpleGrid>
        {/* On a phone the two main buttons share the width, and Delete sits apart below them. */}
        {phone ? (
          <Stack gap="xs" mt="xs">
            <SimpleGrid cols={2} spacing="xs">
              {buttons}
            </SimpleGrid>
            {order ? deleteButton : null}
          </Stack>
        ) : (
          <Group justify="space-between" gap="xs">
            {order ? deleteButton : <span />}
            <Group gap="xs">{buttons}</Group>
          </Group>
        )}
      </Stack>
    </form>
  );
}

export function TrackingLinks({ text }) {
  const links = trackingLinks(text);
  if (!links.length) return null;
  return (
    <Group gap="sm" component="span" data-tracking>
      {links.map((l) => (
        <Anchor
          key={l.number}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          size="xs"
          onClick={(e) => e.stopPropagation()}
        >
          <Group gap={4} component="span" wrap="nowrap">
            <IconTruckDelivery size={14} />
            {l.carrier} {l.number}
          </Group>
        </Anchor>
      ))}
    </Group>
  );
}

// An order's items under their sections, in the grid's order. Items whose part is gone come last, with no heading.
function bySection(project, items) {
  const groups = project.sections
    .map((s) => [
      s.name,
      items.filter((i) => s.parts.some((p) => p.id === i.part)),
    ])
    .filter(([, list]) => list.length);
  const placed = new Set(groups.flatMap(([, list]) => list));
  const rest = items.filter((i) => !placed.has(i));
  return rest.length ? [...groups, [null, rest]] : groups;
}

// An order's parts under their sections. A long order shows its first few, then "n more…" opens the rest.
const FEW = 3;
function OrderLines({ g, order, names }) {
  const { items } = order;
  const [all, setAll] = useState(false);
  const shown =
    all || items.length <= FEW + 1
      ? items
      : bySection(g.project, items)
          .flatMap(([, list]) => list)
          .slice(0, FEW);
  return (
    <Stack gap={2} mt="xs">
      {bySection(g.project, shown).map(([section, list]) => (
        <Stack key={section ?? ""} gap={2} data-order-section={section ?? ""}>
          {section != null ? (
            <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt={4}>
              {section}
            </Text>
          ) : null}
          {list.map((i) => (
            <Group
              key={i.part}
              justify="space-between"
              wrap="nowrap"
              gap="sm"
              data-order-line={i.part}
            >
              <Text size="sm" truncate>
                {names[i.part] ?? i.part}
              </Text>
              <Text size="xs" c="dimmed" className="nowrap">
                <LineDate line={i} />
                <LineText line={i} g={g} />
              </Text>
            </Group>
          ))}
        </Stack>
      ))}
      {shown.length < items.length ? (
        <Anchor
          component="button"
          type="button"
          size="sm"
          ta="left"
          onClick={(e) => {
            e.stopPropagation();
            setAll(true);
          }}
          data-order-more
        >
          {items.length - shown.length} more…
        </Anchor>
      ) : null}
    </Stack>
  );
}

// Each part's own date: the day it came, else the day it should, in the warning color once that has passed.
function LineDate({ line }) {
  if (line.received)
    return (
      <Text span size="xs" c="var(--received-text)" data-line-date="received">
        {`✓ received ${day(line.received)} · `}
      </Text>
    );
  if (!line.expected) return null;
  if (line.expected === today())
    return (
      <Text span size="xs" data-line-date="today">
        <TodayBadge />
        {" · "}
      </Text>
    );
  const late = line.expected < today();
  return (
    <Text
      span
      size="xs"
      c={late ? "warn.8" : undefined}
      data-line-date={late ? "late" : "expected"}
    >
      {`${late ? "late, due" : "expected"} ${day(line.expected)} · `}
    </Text>
  );
}

// The dates an order's parts still on their way are expected, earliest first.
const dueDates = (o) =>
  o.items
    .filter((i) => !i.received)
    .map((i) => i.expected)
    .filter(Boolean)
    .sort();

// Where an order stands, in words and a color: "Expected Dec 18", "1 late, rest expected Dec 18",
// "✓ Received Dec 4". Each part still on its way counts by its own Expected date, the same as its
// row, so the card is late whenever one of its rows is.
export function orderStatus(o) {
  const d = orderDelivery(o, today());
  // `parts` are the clauses of `text`, each kept on one line when the card wraps.
  const say = (parts, rest) => ({
    ...d,
    ...rest,
    parts: parts.filter(Boolean),
    text: parts.filter(Boolean).join(", "),
  });
  if (d.state === "received")
    return say([`✓ Received ${day(d.date)}`], {
      color: "var(--received-text)",
    });
  const dates = dueDates(o);
  const late = dates.filter((x) => x < today());
  const coming = dates.filter((x) => x >= today());
  // When the parts still to come are due, as a span when they differ: "Dec 12 – 13, 2026".
  const due = coming.length ? dayRange(coming[0], coming.at(-1)) : null;
  const got = d.state === "partly" ? `${d.count} of ${d.of} received` : "";
  if (late.length) {
    const parts = due
      ? [got, `${late.length} late`, `rest expected ${due}`]
      : got
        ? [got, "rest late"]
        : ["Late", `expected ${day(late.at(-1))}`];
    return say(parts, { state: "late", color: "warn.7" });
  }
  // All that's still to come is due today: the card shows the Today badge in place of the date.
  if (due && coming[0] === today() && coming.at(-1) === today())
    return { ...say([got], { color: "var(--ordered-text)", today: true }), text: got ? `${got}, rest expected today` : "Expected today" };
  return say(
    due ? [got, `${got ? "rest expected" : "Expected"} ${due}`] : [got],
    { color: "var(--ordered-text)" },
  );
}

// Every order in the project. Those still on their way come first, by when their parts start to
// arrive (undated last), then by when they were placed. Received orders fold away under Received, newest first.
// `only` is the shop it shows, or '' for every shop.
// How far a phone's line of dates sits in, to start under the part's name, past its checkbox.
const DATE_INDENT = 32;

export function OrdersDrawer({ g, opened, onClose, only, setOnly }) {
  const done = (o) => orderDelivery(o, today()).state === "received";
  // With orders at more than one shop, the list can show just one shop's.
  const [archiveOpen, setArchiveOpen] = useState(false);
  // The search finds orders with a part that matches, the same way the grid's search does.
  const [query, setQuery] = useState("");
  const typed = partMatcher(query);
  const where = new Map(
    g.project.sections.flatMap((s) => s.parts.map((p) => [p.id, [p, s.name]])),
  );
  const hit = (o) =>
    !typed ||
    o.items.some((i) => where.has(i.part) && typed(...where.get(i.part)));
  const shopIds = [...new Set(g.orders.map((o) => o.shop))].sort((a, b) =>
    (g.shops[a]?.name ?? a).localeCompare(g.shops[b]?.name ?? b),
  );
  const shop = shopIds.includes(only) ? only : "";
  const shown = g.orders.filter((o) => (!shop || o.shop === shop) && hit(o));
  // The first day the card says the order's parts should come; orders with no date go last. Ties
  // go by when the order was placed: its date, then when it was entered, then its place in the file.
  const due = (o) => dueDates(o)[0] ?? "\uffff";
  const at = new Map(g.orders.map((o, i) => [o.id, i]));
  const placed = (a, b) =>
    a.date.localeCompare(b.date) ||
    (a.created && b.created ? a.created.localeCompare(b.created) : 0) ||
    at.get(a.id) - at.get(b.id);
  const open = shown
    .filter((o) => !done(o))
    .sort((a, b) => due(a).localeCompare(due(b)) || placed(a, b));
  const received = shown
    .filter(done)
    .sort(
      (a, b) =>
        orderDelivery(b, today()).date.localeCompare(
          orderDelivery(a, today()).date,
        ) || b.date.localeCompare(a.date),
    );
  const names = Object.fromEntries(
    allParts(g.project).map((p) => [p.id, p.name]),
  );
  const status = (o) => orderStatus(o);
  const card = (o) => (
    <Paper
      key={o.id}
      withBorder
      radius="md"
      p="sm"
      className={done(o) ? "order-card received" : "order-card"}
      role="button"
      tabIndex={0}
      aria-label={`Open the ${g.shops[o.shop]?.name ?? o.shop} order of ${fullDay(o.date)}`}
      onClick={() => openOrderForm(g, o.shop, o)}
      onKeyDown={(e) =>
        (e.key === "Enter" || e.key === " ") &&
        e.target === e.currentTarget &&
        (e.preventDefault(), openOrderForm(g, o.shop, o))
      }
      data-order={o.id}
    >
      {/* Each date and the order number stay whole, so lines break between them, never inside one. */}
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text fw={600} size="sm">
            {g.shops[o.shop]?.name ?? o.shop}
          </Text>
          <Text size="xs" c="dimmed">
            <span className="nowrap">Ordered {day(o.date)}</span>
            {o.order ? (
              <>
                {" · "}
                <span className="nowrap">#{o.order}</span>
              </>
            ) : null}
          </Text>
        </div>
        {status(o).text ? (
          <Text
            size="xs"
            fw={600}
            c={status(o).color}
            ta="right"
            data-order-status={status(o).state}
          >
            {status(o).parts.map((part, i) => (
              <span key={part}>
                {i ? ", " : ""}
                <span className="nowrap">{part}</span>
              </span>
            ))}
            {status(o).today ? (
              <>
                {status(o).parts.length ? ", " : null}
                <TodayBadge />
              </>
            ) : null}
          </Text>
        ) : null}
      </Group>
      <TrackingLinks text={o.tracking} />
      <OrderLines g={g} order={o} names={names} />
      <Group justify="space-between" mt="xs" gap="xs">
        <Text size="xs" c="dimmed">
          Shipping {g.$(o.shipping ?? 0)} · Tax {g.$(o.tax ?? 0)}
          {g.shops[o.shop]?.international || o.fees
            ? ` · ${feesLabel(g.shops[o.shop])} ${g.$(o.fees ?? 0)}`
            : ""}
        </Text>
        <Text size="sm" fw={600}>
          {g.$(o.total ?? 0)}
        </Text>
      </Group>
      {o.shared ? (
        <Text size="xs" c="dimmed" mt={4} data-order-shared>
          This order also has parts in other projects. This project's share is{" "}
          {g.$(o.spent)}.
        </Text>
      ) : null}
    </Paper>
  );
  return (
    <SidePanel
      icon={IconPackage}
      opened={opened}
      onClose={onClose}
      title={`Orders (${g.orders.length})`}
    >
      <Stack gap="sm" data-orders>
        {shopIds.length > 1 ? (
          <Select
            aria-label="Shop"
            data={[
              { value: "", label: "All shops" },
              ...shopIds.map((id) => ({
                value: id,
                label: `${g.shops[id]?.name ?? id} (${g.orders.filter((o) => o.shop === id).length})`,
              })),
            ]}
            value={shop}
            onChange={(id) => setOnly(id ?? "")}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
            data-orders-shop
          />
        ) : null}
        {g.orders.length ? (
          <TextInput
            placeholder={`Search ${g.term.words}`}
            aria-label={`Search orders by ${g.term.word} name, part number, ${g.section.word} or your own fields`}
            leftSection={<IconSearch size={16} />}
            rightSection={
              query ? (
                <CloseButton
                  size="sm"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                />
              ) : null
            }
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            data-search-box
            data-orders-search
          />
        ) : null}
        {shown.length ? null : (
          <Text size="sm" c="dimmed" data-orders-none>
            {g.orders.length
              ? `No orders have ${g.term.a} matching "${query.trim()}".`
              : "No orders yet. Record one from a shop's ⋯ menu."}
          </Text>
        )}
        {open.map(card)}
        {received.length ? (
          <div data-orders-received>
            <UnstyledButton
              onClick={() => setArchiveOpen(!archiveOpen)}
              aria-expanded={archiveOpen || Boolean(typed)}
              data-orders-archive
            >
              <Group gap={4} wrap="nowrap">
                {archiveOpen ? (
                  <IconChevronDown size={14} />
                ) : (
                  <IconChevronRight size={14} />
                )}
                <Text size="sm" fw={600} c="dimmed">
                  Received ({received.length})
                </Text>
              </Group>
            </UnstyledButton>
            <Collapse expanded={archiveOpen || Boolean(typed)}>
              <Stack gap="sm" mt="sm">
                {received.map(card)}
              </Stack>
            </Collapse>
          </div>
        ) : null}
      </Stack>
    </SidePanel>
  );
}
