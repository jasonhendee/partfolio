// Ordered parts not here yet, from every project: a button in the top bar while there are any,
// counting those due today or late. It opens them grouped by order to tick off what came and check
// it in on the day it did. Parts due later are under On the way, for ones that come early, and fold away.
// The date and Check in stay at the bottom while the list scrolls.
import { ActionIcon, Button, Checkbox, CloseButton, Collapse, Group, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useWindowEvent } from '@mantine/hooks';
import { IconChevronDown, IconChevronRight, IconSearch, IconTruckDelivery } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { arrivals, checkIn, onTheWay } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { DateField } from './Columns.jsx';
import { Dialog } from './Dialog.jsx';
import { day, onDay, partMatcher, today } from './format.js';
import { TrackingLinks } from './Orders.jsx';
import { TodayBadge, notify, usePhone } from './ui.jsx';

const keyOf = ({ id, item }) => `${id} ${item.project} ${item.part}`;

// The parts due and on the way, with the shops and the projects they are in. Projects load only
// when something is on its way.
async function load() {
  const orders = await api.load('orders');
  const due = arrivals(orders, today());
  const coming = onTheWay(orders, today());
  if (!due.length && !coming.length) return { due, coming };
  const refs = [...new Set([...due, ...coming].map((d) => d.item.project))];
  const [shops, ...projects] = await Promise.all([api.load('shops'), ...refs.map((ref) => api.load(`projects/${ref}`).catch(() => null))]);
  return { due, coming, shops, projects: Object.fromEntries(refs.map((ref, n) => [ref, projects[n]])) };
}

// The dialog's footer sticks to its bottom edge and holds the bottom padding itself, the phone's home
// bar included, so no strip of padding shows under it once the list is scrolled to its end.
const FOOTED = { body: { paddingBottom: 0 }, content: { paddingBottom: 0 } };

export function Arrivals({ rev, onSaved }) {
  const [data, setData] = useState({ due: [], coming: [] });
  const [opened, setOpened] = useState(false);
  const phone = usePhone();
  const reload = useCallback(() => load().then(setData, () => {}), []);
  useEffect(() => void reload(), [reload, rev]);
  useWindowEvent('partfolio:saved', reload);
  const { due, coming } = data;
  if (!due.length && !coming.length) return null;
  const late = due.some((d) => d.late);
  const open = () => setOpened(true);
  return (
    <>
      {due.length ? (
        <Button size="compact-sm" variant="light" color={late ? 'warn' : 'blue'} radius="xl" leftSection={<IconTruckDelivery size={16} />} onClick={open} title="Parts arriving today or late" data-arrivals>
          {phone ? due.length : `${due.length} due`}
        </Button>
      ) : (
        <ActionIcon variant="subtle" color="gray" onClick={open} aria-label="Parts on the way" title="Parts on the way" data-arrivals>
          <IconTruckDelivery size={18} />
        </ActionIcon>
      )}
      <Dialog opened={opened} onClose={() => setOpened(false)} icon={IconTruckDelivery} color={late ? 'warn' : undefined} title="Arriving" styles={FOOTED} data-arrivals-dialog>
        {opened ? <CheckIn data={data} onSaved={onSaved} onDone={() => setOpened(false)} /> : null}
      </Dialog>
    </>
  );
}

function CheckIn({ data, onSaved, onDone }) {
  const { due, coming, shops, projects } = data;
  const [picked, setPicked] = useState(() => new Set());
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [comingOpen, setComingOpen] = useState(true);
  const live = [...due, ...coming].filter((d) => picked.has(keyOf(d)));
  const toggle = (d) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(keyOf(d))) next.add(keyOf(d));
      return next;
    });
  // Each part with its section, and the search: a part matches the way the grid's search does, or
  // by its project, its shop, or its order's number or tracking.
  const found = (d) => {
    for (const section of projects?.[d.item.project]?.sections ?? []) for (const part of section.parts) if (part.id === d.item.part) return { part, section: section.name };
    return { part: { name: 'A part no longer in its project' }, section: '' };
  };
  const typed = partMatcher(query);
  const hit = (d) => {
    if (!typed) return true;
    const { part, section } = found(d);
    const more = [projects?.[d.item.project]?.name ?? d.item.project, shops?.[d.order.shop]?.name ?? d.order.shop, d.order.order, d.order.tracking];
    return typed({ ...part, fields: { ...part.fields, ...more.filter(Boolean) } }, section);
  };
  const dueShown = due.filter(hit);
  const comingShown = coming.filter(hit);
  const comingExpanded = comingOpen || Boolean(typed) || !due.length;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.edit('orders', (all) => {
        for (const id of new Set(live.map((d) => d.id)))
          if (all[id]) all[id] = checkIn(all[id], live.filter((d) => d.id === id).map((d) => d.item), date);
      });
      notify(`Checked in ${live.length} ${onDay(date)}.`, 'info');
      setPicked(new Set());
      setDate(today());
      onSaved();
      if (due.every((d) => picked.has(keyOf(d)))) onDone();
    } catch (err) {
      notify(err.message);
    }
    setBusy(false);
  };

  // The parts of one order together, under its shop and tracking numbers.
  const byOrder = (list) => {
    const orders = [];
    for (const d of list) (orders.at(-1)?.[0].id === d.id ? orders.at(-1) : orders[orders.push([]) - 1]).push(d);
    return orders.map((items) => {
      const { id, order } = items[0];
      return (
        <Stack key={id} gap={6} data-arrival-order={id}>
          <Group gap="sm" wrap="wrap">
            <Text size="xs" fw={700} c="dimmed">
              {shops?.[order.shop]?.name ?? order.shop}
            </Text>
            <TrackingLinks text={order.tracking} />
          </Group>
          {items.map((d) => (
            <Checkbox.Card
              key={keyOf(d)}
              checked={picked.has(keyOf(d))}
              onClick={() => toggle(d)}
              p="xs"
              radius="md"
              bg={d.late ? 'warn.0' : undefined}
              bd={d.late ? '1px solid var(--mantine-color-warn-2)' : undefined}
              data-arrival={d.item.part}
            >
              <Group wrap="nowrap" align="flex-start" gap="sm">
                <Checkbox.Indicator mt={2} />
                <div>
                  <Text size="sm">{found(d).part.name}</Text>
                  <Text size="xs" c="dimmed">
                    {projects?.[d.item.project]?.name ?? d.item.project} ·{' '}
                    {!d.late && d.item.expected && d.item.expected <= today() ? (
                      <TodayBadge />
                    ) : (
                      <Text span size="xs" c={d.late ? 'warn.8' : 'blue.7'}>
                        {d.late ? `late, due ${day(d.item.expected)}` : d.item.expected ? `expected ${day(d.item.expected)}` : 'no date yet'}
                      </Text>
                    )}
                  </Text>
                </div>
              </Group>
            </Checkbox.Card>
          ))}
        </Stack>
      );
    });
  };

  return (
    <form onSubmit={save}>
      <Stack gap="md">
        <TextInput
          placeholder="Search"
          aria-label="Search the parts on their way by name, part number, project, shop, order number or tracking"
          leftSection={<IconSearch size={16} />}
          rightSection={query ? <CloseButton size="sm" aria-label="Clear search" onClick={() => setQuery('')} /> : null}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          data-search-box
          data-arrivals-search
        />
        {typed && !dueShown.length && !comingShown.length ? (
          <Text size="sm" c="dimmed" data-arrivals-none>
            Nothing on its way matches "{query.trim()}".
          </Text>
        ) : null}
        {byOrder(dueShown)}
        {comingShown.length ? (
          <div data-arrivals-coming>
            {due.length ? (
              <UnstyledButton onClick={() => setComingOpen(!comingOpen)} aria-expanded={comingExpanded} data-arrivals-coming-toggle>
                <Group gap={4} wrap="nowrap">
                  {comingExpanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                  <Text size="sm" fw={600} c="dimmed">
                    On the way ({comingShown.length})
                  </Text>
                </Group>
              </UnstyledButton>
            ) : null}
            <Collapse expanded={comingExpanded}>
              <Stack gap="md" mt={due.length ? 'sm' : 0}>
                {byOrder(comingShown)}
              </Stack>
            </Collapse>
          </div>
        ) : null}
        <Group justify="flex-end" gap="sm" wrap="nowrap" pos="sticky" bottom={0} pt="sm" bg="var(--mantine-color-body)" style={{ zIndex: 1, borderTop: '1px solid var(--mantine-color-gray-3)', paddingBottom: 'calc(var(--mantine-spacing-sm) + env(safe-area-inset-bottom))' }} data-arrivals-footer>
          <Text size="sm" c="dimmed">
            Received on
          </Text>
          <DateField aria-label="Received on" value={date} onChange={(v) => setDate(v || today())} maxDate={today()} clearable={false} size="sm" data-arrivals-date />
          <Button type="submit" disabled={!live.length} loading={busy} data-arrivals-save>
            {live.length ? `Check in ${live.length}` : 'Check in'}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
