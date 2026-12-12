// Every shop you buy from: a table to edit them in place on a wide screen, and on a phone, one line
// per shop that opens a sheet to edit it.
import { ActionIcon, Anchor, Button, Drawer, Group, Menu, NativeSelect, Popover, Stack, Table, Text, TextInput, Textarea, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { IconArchive, IconArchiveOff, IconChevronDown, IconChevronRight, IconDotsVertical, IconExternalLink, IconLock, IconPlus, IconTrash } from '@tabler/icons-react';
import * as api from './api.js';
import { parseTax, pct, plural } from './format.js';
import { isWebUrl, webUrl } from '../../lib/partfolio.mjs';
import { byShopName, createShop, loadAll, setTax, shopFields, taxKind, taxKinds } from './records.js';
import { EditCell, Page, Problem, Stat, askConfirm, askForm, usePage, usePhone } from './ui.jsx';

const COLUMNS = [
  ['name', 'Shop', 'col-name'],
  ['url', 'Website', 'col-url'],
  ['tax', 'Tax', 'col-tax'],
  ['used', 'Projects', 'num'],
  ['notes', 'Notes', 'col-notes'],
];
const link = (s) => {
  const url = webUrl(s);
  if (url && !isWebUrl(url)) throw new Error('A website must start with https://');
  return url;
};
const ownRate = (shop) => (typeof shop.tax === 'number' && shop.tax > 0 ? pct(shop.tax) : '');

export function ShopsPage() {
  const { data, error, act } = usePage(loadAll);
  const [showArchived, setShowArchived] = useState(false);
  const [open, setOpen] = useState(null);
  const phone = usePhone();
  if (!data) return <Problem error={error} />;
  const { settings, shops, projects } = data;
  const usedBy = (id) => projects.filter(({ project: p }) => p.shops.includes(id) || p.orders?.some((o) => o.shop === id));
  const edit = (id, change) => act(() => api.edit('shops', (all) => change(all[id])));
  const s = {
    settings,
    usedBy,
    edit,
    // Saves one typed field, removing it when emptied.
    save: (id, key, parse = (t) => t.trim()) => (typed) =>
      edit(id, (shop) => {
        const value = parse(typed);
        if (value === undefined || value === '') delete shop[key];
        else shop[key] = value;
      }),
    // Archived shops keep their prices and orders in old projects but leave the lists for new work.
    setArchived: (id, on) => edit(id, (shop) => (on ? (shop.archived = true) : delete shop.archived)),
    remove: async (id) => {
      if (await askConfirm('Delete shop', `Delete ${shops[id].name}?`, 'Delete')) act(() => api.edit('shops', (all) => void delete all[id]));
    },
  };
  const add = () =>
    act(async () => {
      const v = await askForm({ title: 'Add a shop', submit: 'Add', fields: shopFields(settings) });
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
  const archivedToggle = (
    <UnstyledButton onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived} className="section-head totals-toggle" fz="sm" fw={600}>
      <span className="toggle-icon">{showArchived ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</span>
      Archived ({archived.length})
    </UnstyledButton>
  );

  return (
    <Page
      title="Shops"
      stats={[<Stat key="h" label="Home sales tax" value={homeTax} main />, <Stat key="n" label="Shops" value={String(active.length)} />]}
      tools={[
        <Button key="add" leftSection={<IconPlus size={16} />} onClick={add} data-action="add-shop">
          Shop
        </Button>,
      ]}
    >
      {!entries.length ? (
        <Text c="dimmed" ta="center" p="xl">
          Add the places you buy parts or services from: dealers, websites, machine shops.
        </Text>
      ) : phone ? (
        <div className="phone-parts">
          {active.map(([id, v]) => (
            <ShopLine key={id} s={s} id={id} shop={v} onOpen={() => setOpen(id)} />
          ))}
          {archived.length ? (
            <div className="phone-section" data-archived-toggle>
              {archivedToggle}
            </div>
          ) : null}
          {showArchived && archived.map(([id, v]) => <ShopLine key={id} s={s} id={id} shop={v} onOpen={() => setOpen(id)} />)}
          <ShopSheet s={s} id={open} shop={shops[open]} onClose={() => setOpen(null)} />
        </div>
      ) : (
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
            {active.map(([id, v]) => (
              <ShopRow key={id} s={s} id={id} shop={v} />
            ))}
            {archived.length ? (
              <Table.Tr className="section" data-archived-toggle>
                <Table.Th colSpan={COLUMNS.length + 1}>{archivedToggle}</Table.Th>
              </Table.Tr>
            ) : null}
            {showArchived && archived.map(([id, v]) => <ShopRow key={id} s={s} id={id} shop={v} />)}
          </Table.Tbody>
        </Table>
      )}
    </Page>
  );
}

function ShopRow({ s, id, shop }) {
  const cell = (key, parse, props = {}) => (
    <EditCell value={shop[key] ?? ''} aria-label={`${shop.name} ${key}`} data-key={`shop:${id}:${key}`} data-col={key} onCommit={s.save(id, key, parse)} {...props} />
  );
  return (
    <Table.Tr className={shop.archived ? 'row archived' : 'row'} data-shop={id}>
      <Table.Td className="col-name">{cell('name')}</Table.Td>
      <Table.Td className="linked">
        {cell('url', link)}
        {shop.url ? (
          <a className="link" href={shop.url} target="_blank" rel="noreferrer" title="Open website" aria-label={`Open ${shop.name}'s website`}>
            <IconExternalLink size={12} />
          </a>
        ) : null}
      </Table.Td>
      <Table.Td>
        <TaxCell s={s} id={id} shop={shop} />
      </Table.Td>
      <Table.Td className="num pad" data-used>
        <UsedBy s={s} id={id} />
      </Table.Td>
      <Table.Td>{cell('notes', undefined, { tooltip: shop.notes ?? '' })}</Table.Td>
      <Table.Td className="col-menu">
        <ShopActions s={s} id={id} shop={shop} />
      </Table.Td>
    </Table.Tr>
  );
}

// How a shop is taxed, picked from a list. A shop with its own rate shows the rate beside the list;
// picking "Its own rate" asks for one before anything is saved.
function TaxCell({ s, id, shop }) {
  const [asking, setAsking] = useState(false);
  const kind = taxKind(shop);
  const own = kind === 'own' || asking;
  const options = [...(kind === 'unset' ? [['unset', 'Not set: home rate']] : []), ...taxKinds(s.settings)].map(([value, label]) => ({ value, label }));
  return (
    <Group gap={0} wrap="nowrap" className={kind === 'unset' ? 'tax-cell unset' : 'tax-cell'}>
      <NativeSelect
        variant="unstyled"
        classNames={{ input: 'cell' }}
        data={options}
        value={own ? 'own' : kind}
        aria-label={`${shop.name} tax`}
        data-key={`shop:${id}:tax`}
        onChange={(e) => {
          const next = e.currentTarget.value;
          if (next === 'own') return setAsking(true);
          setAsking(false);
          s.edit(id, (x) => setTax(x, next));
        }}
      />
      {own ? (
        <EditCell
          value={ownRate(shop)}
          inputClass="num"
          placeholder="8%"
          autoFocus={asking}
          aria-label={`${shop.name} tax rate`}
          data-key={`shop:${id}:rate`}
          onCommit={async (typed) => {
            if (!typed.trim()) return setAsking(false);
            await s.edit(id, (x) => setTax(x, 'own', typed));
            setAsking(false);
          }}
        />
      ) : null}
    </Group>
  );
}

// How many projects use a shop, opening a list of them.
function UsedBy({ s, id }) {
  const used = s.usedBy(id);
  if (!used.length) return <Text span size="sm" c="dimmed">0</Text>;
  return (
    <Popover position="bottom-end" shadow="md" withinPortal>
      <Popover.Target>
        <Anchor component="button" size="sm" aria-label={`Projects that use this shop: ${used.length}`}>
          {used.length}
        </Anchor>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap={4}>
          {used.map(({ group, id: pid, project }) => (
            <Anchor key={`${group.id}/${pid}`} href={`#/p/${group.id}/${pid}`} size="sm">
              {group.name} / {project.name}
            </Anchor>
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

// Archive, restore or delete. A shop a project uses can be archived but not deleted.
function ShopActions({ s, id, shop }) {
  const used = s.usedBy(id).length > 0;
  return (
    <Menu position="bottom-end" width={220} withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label={`${shop.name} options`} data-shop-menu={id}>
          <IconDotsVertical size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {shop.archived ? (
          <Menu.Item onClick={() => s.setArchived(id, false)} rightSection={<IconArchiveOff size={14} />}>
            Restore
          </Menu.Item>
        ) : (
          <Menu.Item onClick={() => s.setArchived(id, true)} rightSection={<IconArchive size={14} />}>
            Archive
          </Menu.Item>
        )}
        {used ? (
          <Menu.Item disabled rightSection={<IconLock size={14} />} title={`${shop.name} is used in a project, so it can be archived but not deleted.`}>
            Delete
          </Menu.Item>
        ) : (
          <Menu.Item color="red" onClick={() => s.remove(id)} rightSection={<IconTrash size={14} />}>
            Delete
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

function ShopLine({ s, id, shop, onOpen }) {
  const used = s.usedBy(id).length;
  return (
    <UnstyledButton className={shop.archived ? 'phone-part zero' : 'phone-part'} onClick={onOpen} data-shop={id}>
      <div className="phone-part-name">
        <Text size="sm">{shop.name}</Text>
        <Text size="xs" c={taxKind(shop) === 'unset' ? 'orange.8' : 'dimmed'}>
          {taxKind(shop) === 'unset' ? 'Tax not set' : taxKind(shop) === 'own' ? `Tax ${pct(shop.tax)}` : Object.fromEntries(taxKinds(s.settings))[taxKind(shop)]}
        </Text>
      </div>
      <Text size="sm" c="dimmed" className="nowrap" data-used>
        {plural(used, 'project')}
      </Text>
    </UnstyledButton>
  );
}

// A phone's sheet for one shop: its details saved together, then archive or delete.
function ShopSheet({ s, id, shop, onClose }) {
  return (
    <Drawer opened={Boolean(shop)} onClose={onClose} position="bottom" size="auto" styles={{ content: { maxHeight: '90dvh' } }} title={shop && <Text fw={650}>{shop.name}</Text>} data-shop-sheet>
      {shop && <ShopForm key={id} s={s} id={id} shop={shop} onDone={onClose} />}
    </Drawer>
  );
}

function ShopForm({ s, id, shop, onDone }) {
  const kind = taxKind(shop);
  const [v, setV] = useState({ name: shop.name, url: shop.url ?? '', tax: kind === 'unset' ? 'home' : kind, rate: ownRate(shop), notes: shop.notes ?? '' });
  const set = (key) => (e) => setV({ ...v, [key]: e.currentTarget.value });
  const used = s.usedBy(id).length > 0;
  const save = async (e) => {
    e.preventDefault();
    const ok = await s.edit(id, (x) => {
      if (!v.name.trim()) throw new Error('A shop needs a name.');
      x.name = v.name.trim();
      for (const [key, value] of [['url', link(v.url)], ['notes', v.notes.trim()]]) {
        if (value) x[key] = value;
        else delete x[key];
      }
      setTax(x, v.tax, v.rate);
    });
    if (ok) onDone();
  };
  return (
    <form onSubmit={save} data-shop-form>
      <Stack gap="xs">
        <TextInput label="Name" name="name" value={v.name} onChange={set('name')} required />
        <TextInput label="Website" name="url" type="url" placeholder="https://" value={v.url} onChange={set('url')} />
        <Group gap="xs" grow align="flex-start">
          <NativeSelect label="Tax" name="tax" data={taxKinds(s.settings).map(([value, label]) => ({ value, label }))} value={v.tax} onChange={set('tax')} />
          {v.tax === 'own' ? <TextInput label="Its rate" name="rate" placeholder="8%" inputMode="decimal" value={v.rate} onChange={set('rate')} maw={110} /> : null}
        </Group>
        {kind === 'unset' ? (
          <Text size="xs" c="orange.8">
            This shop's tax wasn't set, so it has been counted at the home rate. Saving sets it.
          </Text>
        ) : null}
        <Textarea label="Notes" name="notes" value={v.notes} onChange={set('notes')} autosize minRows={2} />
        <Button type="submit" data-submit>
          Save
        </Button>
        <Group grow>
          <Button variant="default" leftSection={shop.archived ? <IconArchiveOff size={16} /> : <IconArchive size={16} />} onClick={() => s.setArchived(id, !shop.archived).then(onDone)}>
            {shop.archived ? 'Restore' : 'Archive'}
          </Button>
          {used ? null : (
            <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => s.remove(id).then(onDone)}>
              Delete
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}
