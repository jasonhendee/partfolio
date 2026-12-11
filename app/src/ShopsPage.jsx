import { ActionIcon, Button, Switch, Table, Text } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import * as api from './api.js';
import { num, parseMoney, parseTax, pct, taxText } from './format.js';
import { createShop, loadAll, shopFields } from './records.js';
import { EditCell, Page, Problem, Stat, askConfirm, askForm, notify, usePage } from './ui.jsx';

const COLUMNS = [
  ['name', 'Shop', 'col-name'],
  ['url', 'Website', 'col-url'],
  ['international', 'International', 'col-switch'],
  ['tax', 'Sales tax', 'num'],
  ['shipping', 'Shipping', 'num'],
  ['used', 'Projects', 'num'],
  ['notes', 'Notes', 'col-notes'],
];
const text = (s) => s.trim();

export function ShopsPage() {
  const { data, error, act } = usePage(loadAll);
  if (!data) return <Problem error={error} />;
  const { garage, shops, projects } = data;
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
    if (usedIn(id)) return notify(`${shops[id].name} is used in ${usedIn(id)} project(s), as a column or in an order. Remove it there first.`);
    if (await askConfirm('Delete shop', `Delete ${shops[id].name}?`, 'Delete')) act(() => api.edit('shops', (all) => void delete all[id]));
  };
  const add = () =>
    act(async () => {
      const v = await askForm({ title: 'New shop', submit: 'Add', fields: shopFields() });
      if (v) await createShop(v);
    });
  const homeTax = (
    <EditCell
      value={pct(garage.homeTaxRate ?? 0)}
      inputClass="stat-input"
      aria-label="Home tax rate"
      onCommit={(typed) =>
        act(() =>
          api.edit('garage', (g) => {
            const r = parseTax(typed);
            if (typeof r !== 'number') throw new Error('Enter a rate such as 9.1%.');
            g.homeTaxRate = r;
          }),
        )
      }
    />
  );
  const entries = Object.entries(shops);

  return (
    <Page
      title="Shops"
      stats={[<Stat key="h" label="Home sales tax" value={homeTax} main />, <Stat key="n" label="Shops" value={String(entries.length)} />]}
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
              <Table.Th className="col-menu" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {entries.map(([id, v]) => (
              <Table.Tr key={id} className="row" data-shop={id}>
                {cell(id, 'name', v.name, text)}
                {cell(id, 'url', v.url, text)}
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
                {cell(id, 'shipping', v.shipping == null ? '' : num(v.shipping), parseMoney, 'num')}
                <Table.Td className="num pad" data-used>
                  {usedIn(id)}
                </Table.Td>
                {cell(id, 'notes', v.notes, text)}
                <Table.Td className="col-menu">
                  <ActionIcon variant="subtle" color="gray" aria-label={`Delete ${v.name}`} title={`Delete ${v.name}`} onClick={() => remove(id)}>
                    <IconTrash size={16} />
                  </ActionIcon>
                </Table.Td>
              </Table.Tr>
            ))}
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
