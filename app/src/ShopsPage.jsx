import { ActionIcon, Button, Group, Switch, Table, Text, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { IconArchive, IconArchiveOff, IconChevronDown, IconChevronRight, IconPlus, IconTrash } from '@tabler/icons-react';
import * as api from './api.js';
import { parseTax, pct, taxText } from './format.js';
import { isWebUrl, webUrl } from '../../lib/partfolio.mjs';
import { byShopName, createShop, loadAll, shopFields } from './records.js';
import { EditCell, Page, Problem, Stat, askConfirm, askForm, usePage } from './ui.jsx';

const COLUMNS = [
  ['name', 'Shop', 'col-name'],
  ['url', 'Website', 'col-url'],
  ['international', 'International', 'col-switch'],
  ['tax', 'Sales tax', 'num'],
  ['used', 'Projects', 'num'],
  ['notes', 'Notes', 'col-notes'],
];
const text = (s) => s.trim();
const link = (s) => {
  const url = webUrl(s);
  if (url && !isWebUrl(url)) throw new Error('A website must start with https://');
  return url;
};

export function ShopsPage() {
  const { data, error, act } = usePage(loadAll);
  const [showArchived, setShowArchived] = useState(false);
  if (!data) return <Problem error={error} />;
  const { settings, shops, projects } = data;
  const usedIn = (id) => projects.filter(({ project: p }) => p.shops.includes(id) || p.orders?.some((o) => o.shop === id)).length;
  const save = (id, key, parse) => (typed) =>
    act(() =>
      api.edit('shops', (all) => {
        const value = parse(typed);
        if (value === undefined || value === '') delete all[id][key];
        else all[id][key] = value;
      }),
    );
  // An international shop charges no sales tax, so switching drops the rate.
  const setInternational = (id, on) =>
    act(() =>
      api.edit('shops', (all) => {
        if (on) {
          all[id].international = true;
          delete all[id].tax;
        } else delete all[id].international;
      }),
    );
  const cell = (id, key, value, parse, cls) => (
    <Table.Td className={key === 'name' ? 'col-name' : undefined}>
      <EditCell
        value={value ?? ''}
        inputClass={cls}
        tooltip={key === 'notes' ? value : undefined}
        aria-label={`${shops[id].name} ${key}`}
        data-key={`shop:${id}:${key}`}
        data-col={key}
        onCommit={save(id, key, parse)}
      />
    </Table.Td>
  );
  const remove = async (id) => {
    if (await askConfirm('Delete shop', `Delete ${shops[id].name}?`, 'Delete')) act(() => api.edit('shops', (all) => void delete all[id]));
  };
  const add = () =>
    act(async () => {
      const v = await askForm({ title: 'New shop', submit: 'Add', fields: shopFields() });
      if (v) await createShop(v);
    });
  const homeTax = (
    <EditCell
      value={pct(settings.homeTaxRate ?? 0)}
      inputClass="stat-input"
      aria-label="Home tax rate"
      onCommit={(typed) =>
        act(() =>
          api.edit('settings', (g) => {
            const r = parseTax(typed);
            if (typeof r !== 'number') throw new Error('Enter a rate such as 9.1%.');
            g.homeTaxRate = r;
          }),
        )
      }
    />
  );
  const entries = Object.entries(shops).sort(byShopName);
  const active = entries.filter(([, v]) => !v.archived);
  const archived = entries.filter(([, v]) => v.archived);
  // Archived shops keep their prices and orders in old projects but leave the lists for new work.
  const setArchived = (id, on) =>
    act(() =>
      api.edit('shops', (all) => {
        if (on) all[id].archived = true;
        else delete all[id].archived;
      }),
    );
  const row = ([id, v]) => (
            <Table.Tr key={id} className={v.archived ? 'row archived' : 'row'} data-shop={id}>
              {cell(id, 'name', v.name, text)}
              {cell(id, 'url', v.url, link)}
              <Table.Td className="pad col-switch">
                <Switch size="sm" checked={v.international === true} onChange={(e) => setInternational(id, e.currentTarget.checked)} aria-label={`${v.name} is international`} data-key={`shop:${id}:international`} />
              </Table.Td>
              {v.international ? (
                <Table.Td className="num pad">
                  <Text span size="xs" c="dimmed">
                    per item
                  </Text>
                </Table.Td>
              ) : (
                cell(id, 'tax', taxText(v.tax), parseTax, 'num')
              )}
              <Table.Td className="num pad" data-used>
                {usedIn(id)}
              </Table.Td>
              {cell(id, 'notes', v.notes, text)}
              <Table.Td className="col-actions">
                <Group gap={0} wrap="nowrap" justify="flex-end">
                  {v.archived ? (
                    <ActionIcon variant="subtle" color="gray" aria-label={`Restore ${v.name}`} title={`Restore ${v.name}`} onClick={() => setArchived(id, false)}>
                      <IconArchiveOff size={16} />
                    </ActionIcon>
                  ) : usedIn(id) ? (
                    <ActionIcon variant="subtle" color="gray" aria-label={`Archive ${v.name}`} title={`${v.name} is used in a project, so it can be archived but not deleted`} onClick={() => setArchived(id, true)}>
                      <IconArchive size={16} />
                    </ActionIcon>
                  ) : null}
                  {usedIn(id) ? null : (
                    <ActionIcon variant="subtle" color="gray" aria-label={`Delete ${v.name}`} title={`Delete ${v.name}`} onClick={() => remove(id)}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Group>
              </Table.Td>
            </Table.Tr>
  );

  return (
    <Page
      title="Shops"
      stats={[<Stat key="h" label="Home sales tax" value={homeTax} main />, <Stat key="n" label="Shops" value={String(active.length)} />]}
      tools={[
        <Button key="add" leftSection={<IconPlus size={16} />} onClick={add} data-action="add-shop">
          Shop
        </Button>,
        <Text key="hint" size="xs" c="dimmed" ml="auto" visibleFrom="sm">
          Sales tax: "home" for shops that charge your home rate, a rate like 8% for local pickup, 0% for none, blank if unknown. International shops put duties and taxes on each price instead.
        </Text>,
      ]}
    >
      {entries.length ? (
        <Table className="grid list" stickyHeader verticalSpacing={0} horizontalSpacing={0} fz="sm">
          <Table.Thead>
            <Table.Tr className="heads">
              {COLUMNS.map(([key, label, cls]) => (
                <Table.Th key={key} className={cls}>
                  {label}
                </Table.Th>
              ))}
              <Table.Th className="col-actions" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {active.map(row)}
            {archived.length ? (
              <Table.Tr className="section" data-archived-toggle>
                <Table.Th colSpan={COLUMNS.length + 1}>
                  <UnstyledButton onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived} className="section-head totals-toggle" fz="sm" fw={600}>
                    {showArchived ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                    Archived ({archived.length})
                  </UnstyledButton>
                </Table.Th>
              </Table.Tr>
            ) : null}
            {showArchived && archived.map(row)}
          </Table.Tbody>
        </Table>
      ) : (
        <Text c="dimmed" ta="center" p="xl">
          Add the places you buy parts or services from: dealers, websites, machine shops.
        </Text>
      )}
    </Page>
  );
}
