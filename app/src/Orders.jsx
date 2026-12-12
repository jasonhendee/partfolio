// Orders: recording or editing one order and the parts it covers, and the list of a project's orders
// with links to track each shipment.
import { Alert, Anchor, Button, Checkbox, Drawer, FocusTrap, Group, Input, Paper, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconTruckDelivery } from '@tabler/icons-react';
import { useState } from 'react';
import { allParts, listings, newId, orderDelivery, orderEstimate, orderedParts, round } from '../../lib/partfolio.mjs';
import { trackingLinks } from '../../lib/tracking.mjs';
import { day, parseMoney, today } from './format.js';
import { DateField } from './Columns.jsx';
import { askConfirm, notify, usePhone } from './ui.jsx';

// Parts that can go in an order at this shop: priced there and not in another order.
export function orderableParts(g, shop, order) {
  const ordered = orderedParts(g.orders);
  const inOrder = new Set(order?.items.map((i) => i.part));
  return allParts(g.project).filter((p) => inOrder.has(p.id) || (p.qty > 0 && p.prices?.[shop] && !ordered.has(p.id)));
}

// One order line from a part's current price there: listings bought, and a set's size when it is one.
const newLine = (part, shop) => {
  const price = part.prices[shop];
  return { part: part.id, qty: listings(part.qty, price), price: price.price, ...(price.pack ? { pack: price.pack } : {}) };
};

const LineText = ({ line, g }) => (
  <>
    {line.qty} × {line.pack ? `set of ${line.pack} at ` : ''}
    {g.$(line.price)}
  </>
);

let seq = 0;
export function openOrderForm(g, shop, order) {
  const modalId = `order-${++seq}`;
  modals.open({
    modalId,
    size: 'lg',
    title: order ? `${g.shops[shop].name} order` : `Record an order at ${g.shops[shop].name}`,
    children: <OrderForm g={g} shop={shop} order={order} close={() => modals.close(modalId)} />,
  });
}

// Only an international order pays duties; a domestic one may still have fees.
const feesLabel = (shop) => (shop?.international ? 'Duties and fees' : 'Fees');
const amounts = (shop) => [
  ['shipping', 'Shipping'],
  ['tax', 'Tax'],
  ['fees', feesLabel(shop)],
];

function OrderForm({ g, shop, order, close }) {
  const candidates = orderableParts(g, shop, order);
  const [picked, setPicked] = useState(() => (order ? order.items.map((i) => i.part) : (g.result.shops[shop]?.parts ?? [])));
  // A field the owner has not typed in follows the parts picked; null means "work it out".
  const [v, setV] = useState(() =>
    order
      ? { order: order.order ?? '', date: order.date, expected: order.expected ?? '', received: order.received ?? '', tracking: order.tracking ?? '', shipping: String(order.shipping ?? 0), tax: String(order.tax ?? 0), fees: String(order.fees ?? 0), total: String(order.total ?? 0) }
      : { order: '', date: today(), expected: '', received: '', tracking: '', shipping: String(g.project.shipping?.[shop] ?? 0), tax: null, fees: null, total: null },
  );
  // When parts came separately, each has its own received date, by part id.
  const [splitOn, setSplit] = useState(() => Boolean(order?.items.some((i) => i.received)));
  const [got, setGot] = useState(() => Object.fromEntries((order?.items ?? []).map((i) => [i.part, i.received ?? order.received ?? ''])));
  // A single part can't come separately, so it takes the order's day.
  const split = splitOn && picked.length > 1;
  // Lines keep the grid's order, whatever order they were ticked in.
  const place = (id) => candidates.findIndex((p) => p.id === id);
  const lines = [...picked].sort((a, b) => place(a) - place(b)).map((id) => order?.items.find((i) => i.part === id) ?? newLine(candidates.find((p) => p.id === id), shop));
  // Parts this placed order had that are now unticked, such as one the shop cancelled.
  const dropped = (order?.items ?? []).filter((i) => !picked.includes(i.part)).map((i) => candidates.find((p) => p.id === i.part) ?? { name: i.part });
  const subtotal = round(lines.reduce((s, l) => s + l.qty * l.price, 0));
  const estimate = orderEstimate(g.settings, g.shops, shop, candidates.filter((p) => picked.includes(p.id)), Number(String(v.shipping).replace(/[$,]/g, '')) || 0);
  const shown = { ...v, tax: v.tax ?? String(estimate.tax), fees: v.fees ?? String(estimate.fees) };
  const amount = (key) => Number(String(shown[key]).replace(/[$,]/g, '')) || 0;
  shown.total = v.total ?? String(round(subtotal + amount('shipping') + amount('tax') + amount('fees')));
  const field = (name, label, props) => <TextInput name={name} label={label} value={shown[name]} onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })} {...props} />;
  const date = (name, label, props) => <DateField name={name} label={label} value={shown[name]} onChange={(day) => setV({ ...v, [name]: day })} data-date={name} {...props} />;

  const save = async (e) => {
    e.preventDefault();
    if (!lines.length) return notify(`Tick at least one ${g.term.word} for this order.`);
    const ok = await g.editOrders((all) => {
      const id = order?.id ?? newId(Object.keys(all));
      // An order can hold other projects' parts too; this form only changes this project's.
      const others = (all[id]?.items ?? []).filter((i) => i.project !== g.ref);
      const next = {
        shop,
        date: shown.date,
        expected: shown.expected || undefined,
        received: split ? undefined : shown.received || undefined,
        order: shown.order.trim() || undefined,
        tracking: shown.tracking.trim() || undefined,
        items: [...others, ...lines.map(({ received, ...line }) => ({ project: g.ref, ...line, received: split ? got[line.part] || undefined : undefined }))],
        shipping: parseMoney(shown.shipping) ?? 0,
        tax: parseMoney(shown.tax) ?? 0,
        fees: parseMoney(shown.fees) ?? 0,
        total: parseMoney(shown.total) ?? 0,
      };
      all[id] = JSON.parse(JSON.stringify(next));
    });
    if (!ok) return;
    // Setting the order's date makes its parts follow it: their own dates, set before, are cleared.
    const ids = lines.map((l) => l.part);
    if (shown.expected && shown.expected !== order?.expected && allParts(g.project).some((p) => ids.includes(p.id) && p.expected))
      await g.edit((p) => {
        for (const part of allParts(p)) if (ids.includes(part.id)) delete part.expected;
      });
    close();
  };

  const remove = async () => {
    const others = order.shared ? ' It also has rows in other projects, and they go back to their buy lists too.' : '';
    if (!(await askConfirm('Delete order', `Delete this ${g.shops[shop]?.name ?? shop} order? Its ${g.term.words} go back to the buy list.${others}`, 'Delete'))) return;
    if (await g.editOrders((all) => void delete all[order.id])) close();
  };

  const phone = usePhone();
  const buttons = (
    <>
      <Button variant="default" onClick={close}>
        Cancel
      </Button>
      <Button type="submit" data-submit>
        {order ? 'Save order' : 'Record order'}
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
          {date('date', 'Ordered', { required: true, clearable: false })}
          {date('expected', 'Expected')}
          <Stack gap={6}>
            {split ? <TextInput label="Received" value={`${g.term.one} by ${g.term.word}, below`} disabled /> : date('received', 'Received')}
            {picked.length > 1 ? (
              <Checkbox
                size="xs"
                label="Different days"
                checked={split}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  // Switching on starts every part at the order's day; switching off keeps the last day as the order's.
                  if (on) setGot(Object.fromEntries(picked.map((id) => [id, got[id] || shown.received || ''])));
                  else {
                    const days = picked.map((id) => got[id]).filter(Boolean);
                    setV({ ...v, received: days.length === picked.length ? days.sort().at(-1) : '' });
                  }
                  setSplit(on);
                }}
                data-split
              />
            ) : null}
          </Stack>
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {field('order', 'Order number')}
          {field('tracking', 'Tracking numbers', { placeholder: 'One or more, separated by spaces', description: <TrackingLinks text={shown.tracking} />, inputWrapperOrder: ['label', 'input', 'description'] })}
        </SimpleGrid>
        <div>
          <Input.Label>{`${g.term.many} in this order`}</Input.Label>
          <Stack gap={6} mt={6}>
            {candidates.length ? null : <Text size="sm" c="dimmed">No {g.term.words} are priced at this shop and still to order.</Text>}
            {g.project.sections.map((section, si) => {
              const parts = candidates.filter((p) => section.parts.includes(p));
              const ids = parts.map((p) => p.id);
              const all = ids.every((id) => picked.includes(id));
              return parts.length ? (
                <Stack key={si} gap={6} data-order-section={section.name}>
                  {/* Ticks or clears every row in the section. */}
                  <Checkbox
                    mt={4}
                    checked={all}
                    indeterminate={!all && ids.some((id) => picked.includes(id))}
                    onChange={() => setPicked(all ? picked.filter((id) => !ids.includes(id)) : [...picked, ...ids.filter((id) => !picked.includes(id))])}
                    aria-label={`All of ${section.name}`}
                    label={
                      <Text span size="xs" fw={600} c="dimmed" tt="uppercase">
                        {section.name}
                      </Text>
                    }
                    data-order-all={section.name}
                  />
                  {parts.map((p) => {
                    const line = order?.items.find((i) => i.part === p.id) ?? newLine(p, shop);
                    // A row with its own received date beside it cuts its name short rather than wrapping.
                    const dated = split && picked.includes(p.id);
                    return (
                      <Group key={p.id} justify="space-between" wrap="nowrap" gap="sm">
                        <Checkbox
                          value={p.id}
                          name="part"
                          checked={picked.includes(p.id)}
                          onChange={() => setPicked(picked.includes(p.id) ? picked.filter((id) => id !== p.id) : [...picked, p.id])}
                          styles={dated ? { root: { minWidth: 0 }, body: { minWidth: 0 }, labelWrapper: { minWidth: 0 } } : undefined}
                          label={
                            <Group gap="xs" wrap="nowrap">
                              <Text span inherit truncate={dated} title={dated ? p.name : undefined}>
                                {p.name}
                              </Text>
                              {/* A row with a date beside it leaves out its price, to keep room for its name. */}
                              {dated ? null : (
                                <Text span size="xs" c="dimmed">
                                  <LineText line={line} g={g} />
                                </Text>
                              )}
                            </Group>
                          }
                        />
                        {dated ? (
                          <DateField
                            size="xs"
                            w={136}
                            style={{ flex: 'none' }}
                            aria-label={`${p.name} received`}
                            value={got[p.id] ?? ''}
                            onChange={(day) => setGot({ ...got, [p.id]: day })}
                            data-item-received={p.id}
                          />
                        ) : null}
                      </Group>
                    );
                  })}
                </Stack>
              ) : null;
            })}
          </Stack>
        </div>
        {dropped.length ? (
          <Alert color="orange" variant="light" p="xs" icon={<IconAlertTriangle size={18} />} data-dropped>
            <Text size="sm">
              {picked.length
                ? `${dropped.map((p) => p.name).join(', ')} ${dropped.length === 1 ? 'goes' : 'go'} back on your buy list when you save. Lower the total if you were refunded.`
                : `This order would have no ${g.term.words}. If it was cancelled, delete the order instead.`}
            </Text>
          </Alert>
        ) : null}
        <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
          {amounts(g.shops[shop]).map(([key, label]) => field(key, label, { key, inputMode: 'decimal' }))}
          {field('total', 'Total charged', { inputMode: 'decimal' })}
        </SimpleGrid>
        {/* On a phone the two main buttons share the width, and Delete sits apart below them. */}
        {phone ? (
          <Stack gap="xs" mt="xs">
            <SimpleGrid cols={2} spacing="xs">{buttons}</SimpleGrid>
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
        <Anchor key={l.number} href={l.url} target="_blank" rel="noreferrer" size="xs" onClick={(e) => e.stopPropagation()}>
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
  const groups = project.sections.map((s) => [s.name, items.filter((i) => s.parts.some((p) => p.id === i.part))]).filter(([, list]) => list.length);
  const placed = new Set(groups.flatMap(([, list]) => list));
  const rest = items.filter((i) => !placed.has(i));
  return rest.length ? [...groups, [null, rest]] : groups;
}

// An order's parts under their sections. A long order shows its first few, then "n more…" opens the rest.
const FEW = 3;
function OrderLines({ g, order, names }) {
  const { items } = order;
  // An order that came in parts marks each one, unless they all came the same day, which the card already says.
  const days = new Set(items.map((i) => i.received ?? ''));
  const split = items.some((i) => i.received) && days.size > 1;
  const [all, setAll] = useState(false);
  const shown = all || items.length <= FEW + 1 ? items : bySection(g.project, items).flatMap(([, list]) => list).slice(0, FEW);
  return (
    <Stack gap={2} mt="xs">
      {bySection(g.project, shown).map(([section, list]) => (
        <Stack key={section ?? ''} gap={2} data-order-section={section ?? ''}>
          {section != null ? (
            <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt={4}>
              {section}
            </Text>
          ) : null}
          {list.map((i) => (
            <Group key={i.part} justify="space-between" wrap="nowrap" gap="sm" data-order-line={i.part}>
              <Text size="sm" truncate>
                {names[i.part] ?? i.part}
              </Text>
              <Text size="xs" c="dimmed" className="nowrap">
                {split ? (i.received ? <Text span size="xs" c="var(--received-text)">{`✓ received ${day(i.received)} · `}</Text> : 'on its way · ') : null}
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

// Where an order stands, in words and a color: "Expected Dec 18", "1 late, rest expected Dec 18",
// "✓ Received Dec 4". Each part still on its way counts by its own Expected By date if it has one,
// else the order's, the same as its row, so the card is late whenever one of its rows is.
export function orderStatus(o, project) {
  const d = orderDelivery(o, today());
  if (d.state === 'received') return { ...d, text: `✓ Received ${day(d.date)}`, color: 'var(--received-text)' };
  const own = new Map(allParts(project).map((p) => [p.id, p.expected]));
  const dates = o.items.filter((i) => !(i.received ?? o.received)).map((i) => own.get(i.part) ?? o.expected).filter(Boolean).sort();
  const late = dates.filter((x) => x < today());
  const due = dates.filter((x) => x >= today()).at(-1);
  const got = d.state === 'partly' ? `${d.count} of ${d.of} received` : '';
  const join = (...parts) => parts.filter(Boolean).join(', ');
  if (late.length) {
    const text = due ? join(got, `${late.length} late`, `rest expected ${day(due)}`) : got ? join(got, 'rest late') : `Late, expected ${day(late.at(-1))}`;
    return { ...d, state: 'late', text, color: 'orange.7' };
  }
  const text = due ? join(got, `${got ? 'rest expected' : 'Expected'} ${day(due)}`) : got;
  return { ...d, text, color: 'var(--ordered-text)' };
}

// Every order in the project: those still on their way first, then those received, newest first in each.
export function OrdersDrawer({ g, opened, onClose }) {
  const done = (o) => orderDelivery(o, today()).state === 'received';
  // With orders at more than one shop, the list can show just one shop's.
  const [only, setOnly] = useState('');
  const shopIds = [...new Set(g.orders.map((o) => o.shop))].sort((a, b) => (g.shops[a]?.name ?? a).localeCompare(g.shops[b]?.name ?? b));
  const shop = shopIds.includes(only) ? only : '';
  const orders = [...g.orders].filter((o) => !shop || o.shop === shop).sort((a, b) => done(a) - done(b) || b.date.localeCompare(a.date));
  const names = Object.fromEntries(allParts(g.project).map((p) => [p.id, p.name]));
  const status = (o) => orderStatus(o, g.project);
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size="md" title={`Orders (${g.orders.length})`}>
      <Stack gap="sm" data-orders>
        {shopIds.length > 1 ? (
          <Select
            aria-label="Shop"
            data={[{ value: '', label: 'All shops' }, ...shopIds.map((id) => ({ value: id, label: `${g.shops[id]?.name ?? id} (${g.orders.filter((o) => o.shop === id).length})` }))]}
            value={shop}
            onChange={(id) => setOnly(id ?? '')}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
            data-orders-shop
          />
        ) : null}
        {orders.length ? null : (
          <Text size="sm" c="dimmed">
            No orders yet. Record one from a shop's ⋯ menu.
          </Text>
        )}
        {orders.map((o) => (
          <Paper
            key={o.id}
            withBorder
            radius="md"
            p="sm"
            className={done(o) ? 'order-card received' : 'order-card'}
            role="button"
            tabIndex={0}
            aria-label={`Open the ${g.shops[o.shop]?.name ?? o.shop} order of ${day(o.date)}`}
            onClick={() => openOrderForm(g, o.shop, o)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), openOrderForm(g, o.shop, o))}
            data-order={o.id}
          >
            <Group justify="space-between" wrap="nowrap" align="flex-start">
              <div>
                <Text fw={600} size="sm">
                  {g.shops[o.shop]?.name ?? o.shop}
                </Text>
                <Text size="xs" c="dimmed">
                  Ordered {day(o.date)}
                  {o.order ? ` · #${o.order}` : ''}
                </Text>
              </div>
              {status(o).text ? (
                <Text size="xs" fw={600} c={status(o).color} ta="right" data-order-status={status(o).state}>
                  {status(o).text}
                </Text>
              ) : null}
            </Group>
            <TrackingLinks text={o.tracking} />
            <OrderLines g={g} order={o} names={names} />
            <Group justify="space-between" mt="xs" gap="xs">
              <Text size="xs" c="dimmed">
                Shipping {g.$(o.shipping ?? 0)} · Tax {g.$(o.tax ?? 0)}
                {g.shops[o.shop]?.international || o.fees ? ` · ${feesLabel(g.shops[o.shop])} ${g.$(o.fees ?? 0)}` : ''}
              </Text>
              <Text size="sm" fw={600}>
                {g.$(o.total ?? 0)}
              </Text>
            </Group>
            {o.shared ? (
              <Text size="xs" c="dimmed" mt={4} data-order-shared>
                This order also has parts in other projects. This project's share is {g.$(o.spent)}.
              </Text>
            ) : null}
          </Paper>
        ))}
      </Stack>
    </Drawer>
  );
}
