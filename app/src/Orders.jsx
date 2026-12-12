// Orders: recording or editing one order and the parts it covers, and the list of a project's orders
// with links to track each shipment.
import { ActionIcon, Alert, Anchor, Button, Checkbox, Drawer, Group, Paper, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconPencil, IconTrash, IconTruckDelivery } from '@tabler/icons-react';
import { useState } from 'react';
import { allParts, listings, newId, orderEstimate, orderedParts, round } from '../../lib/partfolio.mjs';
import { trackingLinks } from '../../lib/tracking.mjs';
import { day, parseMoney, today } from './format.js';
import { askConfirm, notify } from './ui.jsx';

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
    title: `${order ? 'Order' : 'Record an order'} at ${g.shops[shop].name}`,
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
      ? { order: order.order ?? '', date: order.date, tracking: order.tracking ?? '', shipping: String(order.shipping ?? 0), tax: String(order.tax ?? 0), fees: String(order.fees ?? 0), total: String(order.total ?? 0) }
      : { order: '', date: today(), tracking: '', shipping: String(g.project.shipping?.[shop] ?? 0), tax: null, fees: null, total: null },
  );
  const lines = picked.map((id) => order?.items.find((i) => i.part === id) ?? newLine(candidates.find((p) => p.id === id), shop));
  // Parts this placed order had that are now unticked, such as one the shop cancelled.
  const dropped = (order?.items ?? []).filter((i) => !picked.includes(i.part)).map((i) => candidates.find((p) => p.id === i.part) ?? { name: i.part });
  const subtotal = round(lines.reduce((s, l) => s + l.qty * l.price, 0));
  const estimate = orderEstimate(g.settings, g.shops, shop, candidates.filter((p) => picked.includes(p.id)), Number(String(v.shipping).replace(/[$,]/g, '')) || 0);
  const shown = { ...v, tax: v.tax ?? String(estimate.tax), fees: v.fees ?? String(estimate.fees) };
  const amount = (key) => Number(String(shown[key]).replace(/[$,]/g, '')) || 0;
  shown.total = v.total ?? String(round(subtotal + amount('shipping') + amount('tax') + amount('fees')));
  const field = (name, label, props) => <TextInput name={name} label={label} value={shown[name]} onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })} {...props} />;

  const save = async (e) => {
    e.preventDefault();
    if (!lines.length) return notify('Tick at least one part for this order.');
    const ok = await g.editOrders((all) => {
      const id = order?.id ?? newId(Object.keys(all));
      // An order can hold other projects' parts too; this form only changes this project's.
      const others = (all[id]?.items ?? []).filter((i) => i.project !== g.ref);
      const next = {
        shop,
        date: shown.date,
        order: shown.order.trim() || undefined,
        tracking: shown.tracking.trim() || undefined,
        items: [...others, ...lines.map((line) => ({ project: g.ref, ...line }))],
        shipping: parseMoney(shown.shipping) ?? 0,
        tax: parseMoney(shown.tax) ?? 0,
        fees: parseMoney(shown.fees) ?? 0,
        total: parseMoney(shown.total) ?? 0,
      };
      all[id] = JSON.parse(JSON.stringify(next));
    });
    if (ok) close();
  };

  return (
    <form onSubmit={save} data-order-form>
      <Stack gap="sm">
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {field('order', 'Order number', { 'data-autofocus': true })}
          {field('date', 'Date', { type: 'date', required: true })}
        </SimpleGrid>
        {field('tracking', 'Tracking numbers', { placeholder: 'One or more, separated by spaces', description: <TrackingLinks text={shown.tracking} /> })}
        <Checkbox.Group label="Parts in this order" value={picked} onChange={setPicked}>
          <Stack gap={6} mt={6}>
            {candidates.length ? null : <Text size="sm" c="dimmed">No parts are priced at this shop and still to order.</Text>}
            {g.project.sections.map((section, si) => {
              const parts = candidates.filter((p) => section.parts.includes(p));
              return parts.length ? (
                <Stack key={si} gap={6} data-order-section={section.name}>
                  <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt={4}>
                    {section.name}
                  </Text>
                  {parts.map((p) => {
                    const line = order?.items.find((i) => i.part === p.id) ?? newLine(p, shop);
                    return (
                      <Checkbox
                        key={p.id}
                        value={p.id}
                        name="part"
                        label={
                          <Group gap="xs" wrap="nowrap">
                            <span>{p.name}</span>
                            <Text span size="xs" c="dimmed">
                              <LineText line={line} g={g} />
                            </Text>
                          </Group>
                        }
                      />
                    );
                  })}
                </Stack>
              ) : null;
            })}
          </Stack>
        </Checkbox.Group>
        {dropped.length ? (
          <Alert color="orange" variant="light" p="xs" icon={<IconAlertTriangle size={18} />} data-dropped>
            <Text size="sm">
              {picked.length
                ? `${dropped.map((p) => p.name).join(', ')} ${dropped.length === 1 ? 'goes' : 'go'} back on your buy list when you save. Lower the total if you were refunded.`
                : 'This order would have no parts. If it was cancelled, delete it from the orders list instead.'}
            </Text>
          </Alert>
        ) : null}
        <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
          {amounts(g.shops[shop]).map(([key, label]) => field(key, label, { key, inputMode: 'decimal' }))}
          {field('total', 'Total charged', { inputMode: 'decimal' })}
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          Items come to {g.$(subtotal)}. {g.shops[shop].international ? 'Tax, duties' : 'Tax'} and the total follow the parts you tick until you type your own.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" data-submit>
            {order ? 'Save order' : 'Record order'}
          </Button>
        </Group>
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

// Every order in the project, newest first.
export function OrdersDrawer({ g, opened, onClose }) {
  const orders = [...g.orders].sort((a, b) => b.date.localeCompare(a.date));
  const names = Object.fromEntries(allParts(g.project).map((p) => [p.id, p.name]));
  const remove = async (o) => {
    const others = o.shared ? ' It also has parts in other projects, and they go back to their buy lists too.' : '';
    if (await askConfirm('Delete order', `Delete this ${g.shops[o.shop]?.name ?? o.shop} order? Its parts go back to the buy list.${others}`, 'Delete')) g.editOrders((all) => void delete all[o.id]);
  };
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size="md" title={`Orders (${orders.length})`}>
      <Stack gap="sm" data-orders>
        {orders.length ? null : (
          <Text size="sm" c="dimmed">
            No orders yet. Record one from a shop's ⋯ menu.
          </Text>
        )}
        {orders.map((o) => (
          <Paper key={o.id} withBorder radius="md" p="sm" data-order={o.id}>
            <Group justify="space-between" wrap="nowrap" align="flex-start">
              <div>
                <Text fw={600} size="sm">
                  {g.shops[o.shop]?.name ?? o.shop}
                </Text>
                <Text size="xs" c="dimmed">
                  {day(o.date)}
                  {o.order ? ` · #${o.order}` : ''}
                </Text>
              </div>
              <Group gap={0} wrap="nowrap">
                <ActionIcon variant="subtle" color="gray" aria-label="Edit order" title="Edit order" onClick={() => openOrderForm(g, o.shop, o)}>
                  <IconPencil size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="gray" aria-label="Delete order" title="Delete order" onClick={() => remove(o)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Group>
            <TrackingLinks text={o.tracking} />
            <Stack gap={2} mt="xs">
              {o.items.map((i) => (
                <Group key={i.part} justify="space-between" wrap="nowrap" gap="sm">
                  <Text size="sm" truncate>
                    {names[i.part] ?? i.part}
                  </Text>
                  <Text size="xs" c="dimmed" className="nowrap">
                    <LineText line={i} g={g} />
                  </Text>
                </Group>
              ))}
            </Stack>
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
