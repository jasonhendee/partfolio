// Parts due today or late, from every project: a button in the top bar when there are any, which
// opens them grouped by order to tick off what came and check it in on the day it did.
import { Button, Checkbox, Group, Stack, Text } from '@mantine/core';
import { useWindowEvent } from '@mantine/hooks';
import { IconTruckDelivery } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { allParts, arrivals, checkIn } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { DateField } from './Columns.jsx';
import { Dialog } from './Dialog.jsx';
import { day, today } from './format.js';
import { TrackingLinks } from './Orders.jsx';
import { notify, usePhone } from './ui.jsx';

const keyOf = ({ id, item }) => `${id} ${item.project} ${item.part}`;

// The due parts, with the shops and the projects they are in. Projects load only when something is due.
async function load() {
  const due = arrivals(await api.load('orders'), today());
  if (!due.length) return { due };
  const refs = [...new Set(due.map((d) => d.item.project))];
  const [shops, ...projects] = await Promise.all([api.load('shops'), ...refs.map((ref) => api.load(`projects/${ref}`).catch(() => null))]);
  return { due, shops, projects: Object.fromEntries(refs.map((ref, n) => [ref, projects[n]])) };
}

export function Arrivals({ rev, onSaved }) {
  const [data, setData] = useState({ due: [] });
  const [opened, setOpened] = useState(false);
  const phone = usePhone();
  const reload = useCallback(() => load().then(setData, () => {}), []);
  useEffect(() => void reload(), [reload, rev]);
  useWindowEvent('partfolio:saved', reload);
  const { due } = data;
  if (!due.length) return null;
  const late = due.some((d) => d.late);
  return (
    <>
      <Button size="compact-sm" variant="light" color={late ? 'orange' : 'blue'} radius="xl" leftSection={<IconTruckDelivery size={16} />} onClick={() => setOpened(true)} title="Parts arriving today or late" data-arrivals>
        {phone ? due.length : `${due.length} due`}
      </Button>
      <Dialog opened={opened} onClose={() => setOpened(false)} icon={IconTruckDelivery} color={late ? 'orange' : undefined} title="Arriving today" data-arrivals-dialog>
        {opened ? <CheckIn data={data} onSaved={onSaved} onDone={() => setOpened(false)} /> : null}
      </Dialog>
    </>
  );
}

function CheckIn({ data, onSaved, onDone }) {
  const { due, shops, projects } = data;
  const [picked, setPicked] = useState(() => new Set());
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const live = due.filter((d) => picked.has(keyOf(d)));
  const toggle = (d) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(keyOf(d))) next.add(keyOf(d));
      return next;
    });
  // The parts of one order together, under its shop and tracking numbers.
  const orders = [];
  for (const d of due) (orders.at(-1)?.[0].id === d.id ? orders.at(-1) : orders[orders.push([]) - 1]).push(d);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.edit('orders', (all) => {
        for (const id of new Set(live.map((d) => d.id)))
          if (all[id]) all[id] = checkIn(all[id], live.filter((d) => d.id === id).map((d) => d.item), date);
      });
      notify(`Checked in ${live.length} on ${day(date)}.`, 'info');
      setPicked(new Set());
      setDate(today());
      onSaved();
      if (live.length === due.length) onDone();
    } catch (err) {
      notify(err.message);
    }
    setBusy(false);
  };

  return (
    <form onSubmit={save}>
      <Stack gap="md">
        {orders.map((items) => {
          const { id, order } = items[0];
          return (
            <Stack key={id} gap={6} data-arrival-order={id}>
              <Group gap="sm" wrap="wrap">
                <Text size="xs" fw={700} c="dimmed">
                  {shops?.[order.shop]?.name ?? order.shop}
                </Text>
                <TrackingLinks text={order.tracking} />
              </Group>
              {items.map((d) => {
                const project = projects?.[d.item.project];
                const name = allParts(project ?? { sections: [] }).find((p) => p.id === d.item.part)?.name ?? 'A part no longer in its project';
                return (
                  <Checkbox.Card
                    key={keyOf(d)}
                    checked={picked.has(keyOf(d))}
                    onClick={() => toggle(d)}
                    p="xs"
                    radius="md"
                    bg={d.late ? 'orange.0' : undefined}
                    bd={d.late ? '1px solid var(--mantine-color-orange-2)' : undefined}
                    data-arrival={d.item.part}
                  >
                    <Group wrap="nowrap" align="flex-start" gap="sm">
                      <Checkbox.Indicator mt={2} />
                      <div>
                        <Text size="sm">{name}</Text>
                        <Text size="xs" c="dimmed">
                          {project?.name ?? d.item.project} ·{' '}
                          <Text span size="xs" c={d.late ? 'orange.8' : 'blue.7'}>
                            {d.late ? `late, due ${day(d.item.expected)}` : 'today'}
                          </Text>
                        </Text>
                      </div>
                    </Group>
                  </Checkbox.Card>
                );
              })}
            </Stack>
          );
        })}
        <Group justify="flex-end" gap="sm" wrap="nowrap">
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
