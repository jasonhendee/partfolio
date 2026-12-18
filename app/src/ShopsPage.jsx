// Every shop you buy from: a table to edit them in place on a wide screen, and on a phone, one line
// per shop that opens a sheet to edit it.
import { ActionIcon, Anchor, Button, Checkbox, Group, Menu, NativeSelect, Popover, Stack, Table, Text, TextInput, Textarea, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { IconArchive, IconArchiveOff, IconChevronDown, IconChevronRight, IconDotsVertical, IconExternalLink, IconLock, IconPencil, IconPlus, IconTrash, IconBuildingStore } from '@tabler/icons-react';
import * as api from './api.js';
import { money, pct, plural, taxLabel } from './format.js';
import { isWebUrl, kindsOf, plan, projectOrders, round, staleDays, webUrl } from '../../lib/partfolio.mjs';
import { WHERE, byShopName, createShop, loadAll, rateOf, setTax, shopFields, taxKind, taxKinds } from './records.js';
import { Dialog } from './Dialog.jsx';
import { EditCell, Page, Problem, Stat, askConfirm, askForm, usePage, usePhone } from './ui.jsx';

const COLUMNS = [
  ['name', 'Shop', 'col-name'],
  ['url', 'Website', 'col-url'],
  ['where', 'Ships from', 'col-where'],
  ['tax', 'Tax', 'col-tax'],
  ['used', 'Projects', 'num'],
  ['toBuy', 'To buy', 'num'],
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
  const { settings, shops, projects, orders } = data;
  const ordersAt = (id) => new Set(Object.values(orders).filter((o) => o.shop === id).flatMap((o) => (o.items ?? []).map((i) => i.project)));
  const usedBy = (id) => projects.filter(({ ref, project: p }) => p.shops.includes(id) || ordersAt(id).has(ref));
  const edit = (id, change) => act(() => api.edit('shops', (all) => change(all[id])));
  // What is left to buy at each shop, project by project, from each project's plan: the parts
  // cheapest (or pinned) there, with their tax and the shipping the project expects.
  const toBuy = {};
  for (const { group, id: pid, ref, project } of projects)
    for (const [id, t] of Object.entries(plan(settings, shops, project, projectOrders(orders, ref)).shops))
      (toBuy[id] ??= []).push({ ref, name: `${group.name} / ${project.name}`, href: `#/p/${ref}`, parts: t.parts.length, total: t.total });
  const s = {
    settings,
    usedBy,
    toBuy: (id) => toBuy[id] ?? [],
    $: (n) => money(n, settings.currency ?? 'USD'),
    edit,
    open: setOpen,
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
      const v = await askForm({ icon: IconBuildingStore, title: 'Add a shop', submit: 'Add', fields: shopFields(settings) });
      if (v) await createShop(v);
    });
  const homeTax = (
    <Anchor href="#/settings" c="inherit" fw={700} title="Change it in Settings" data-home-tax>
      {pct(settings.homeTaxRate ?? 0)}
    </Anchor>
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
      <ShopSheet s={s} id={open} shop={shops[open]} onClose={() => setOpen(null)} />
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
        <NativeSelect
          variant="unstyled"
          classNames={{ input: 'cell' }}
          data={WHERE.map(([value, label]) => ({ value, label }))}
          value={shop.international ? 'international' : 'domestic'}
          aria-label={`Where ${shop.name} ships from`}
          data-key={`shop:${id}:where`}
          onChange={(e) => {
            const intl = e.currentTarget.value === 'international';
            s.edit(id, (x) => {
              if (intl) x.international = true;
              else {
                delete x.international;
                delete x.duty;
              }
            });
          }}
        />
      </Table.Td>
      <Table.Td>
        <TaxCell s={s} id={id} shop={shop} />
      </Table.Td>
      <Table.Td className="num pad" data-used>
        <UsedBy s={s} id={id} />
      </Table.Td>
      <Table.Td className="num pad" data-to-buy={id}>
        <ToBuy s={s} id={id} />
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

// What is left to buy at a shop across every project. Clicking it lists each project's share,
// to see what an order there would cost now rather than waiting to buy everything at once.
const sumToBuy = (list) => round(list.reduce((t, p) => t + p.total, 0));
function ToBuy({ s, id }) {
  const list = s.toBuy(id);
  if (!list.length) return <Text span size="sm" c="dimmed">–</Text>;
  return (
    <Popover position="bottom-end" shadow="md" withinPortal>
      <Popover.Target>
        <Anchor component="button" size="sm" className="tabular" aria-label={`Left to buy at this shop: ${s.$(sumToBuy(list))}`}>
          {s.$(sumToBuy(list))}
        </Anchor>
      </Popover.Target>
      <Popover.Dropdown>
        <ToBuyList s={s} list={list} />
      </Popover.Dropdown>
    </Popover>
  );
}

// Each project's share of what is left to buy at a shop, with its parts and tax and its expected shipping.
function ToBuyList({ s, list }) {
  return (
    <Stack gap={4} data-to-buy-list>
      {list.map((p) => (
        <Group key={p.ref} justify="space-between" gap="xl" wrap="nowrap">
          <Anchor href={p.href} size="sm">
            {p.name}{' '}
            <Text span size="xs" c="dimmed">
              {plural(p.parts, 'part')}
            </Text>
          </Anchor>
          <Text size="sm" className="tabular">
            {s.$(p.total)}
          </Text>
        </Group>
      ))}
      <Text size="xs" c="dimmed">
        With tax, and the shipping each project expects there.
      </Text>
    </Stack>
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
        <Menu.Item onClick={() => s.open(id)} rightSection={<IconPencil size={14} />} data-edit-shop={id}>
          Edit
        </Menu.Item>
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
        <Text size="xs" c={taxKind(shop) === 'unset' ? 'warn.8' : 'dimmed'}>
          {taxLabel(shop, s.settings)}
        </Text>
      </div>
      <div style={{ textAlign: 'right' }}>
        <Text size="sm" c="dimmed" className="nowrap" data-used>
          {plural(used, 'project')}
        </Text>
        {s.toBuy(id).length ? (
          <Text size="xs" className="nowrap tabular" data-to-buy={id}>
            {s.$(sumToBuy(s.toBuy(id)))} to buy
          </Text>
        ) : null}
      </div>
    </UnstyledButton>
  );
}

// Everything about one shop, saved together, then archive or delete: a sheet on a phone, a dialog on a wide screen.
function ShopSheet({ s, id, shop, onClose }) {
  const title = shop?.name;
  // What is left to buy there sits above the form, which is how a phone sees it.
  const left = shop ? s.toBuy(id) : [];
  const form = shop && (
    <Stack gap="md">
      {left.length ? (
        <Stack gap={6}>
          <Text size="sm" fw={600}>
            To buy here: {s.$(sumToBuy(left))}
          </Text>
          <ToBuyList s={s} list={left} />
        </Stack>
      ) : null}
      <ShopForm key={id} s={s} id={id} shop={shop} onDone={onClose} />
    </Stack>
  );
  return (
    <Dialog icon={IconBuildingStore} opened={Boolean(shop)} onClose={onClose} title={title} data-shop-sheet>
      {form}
    </Dialog>
  );
}

// A three-way choice: follow the app's setting, or say yes or no for this shop.
const own = (value) => (value === true ? 'yes' : value === false ? 'no' : 'default');
const fromOwn = (choice) => (choice === 'yes' ? true : choice === 'no' ? false : undefined);

function ShopForm({ s, id, shop, onDone }) {
  const kind = taxKind(shop);
  const kinds = kindsOf(s.settings);
  const [v, setV] = useState({
    name: shop.name,
    url: shop.url ?? '',
    where: shop.international ? 'international' : 'domestic',
    tax: kind === 'unset' ? 'home' : kind,
    rate: ownRate(shop),
    duty: shop.duty ? pct(shop.duty) : '',
    taxShipping: own(shop.taxShipping),
    stale: shop.staleDays === undefined ? 'default' : shop.staleDays === 0 ? 'never' : 'days',
    staleDays: shop.staleDays ? String(shop.staleDays) : '',
    taxed: Object.fromEntries(kinds.map((k) => [k.id, own(shop.taxed?.[k.id])])),
    offers: kinds.filter((k) => !shop.offers || shop.offers.includes(k.id)).map((k) => k.id),
    notes: shop.notes ?? '',
  });
  const set = (key) => (e) => setV({ ...v, [key]: e.currentTarget.value });
  const used = s.usedBy(id).length > 0;
  const yesNo = (yes) => [
    { value: 'default', label: `As in Settings (${yes ? 'yes' : 'no'})` },
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ];
  const save = async (e) => {
    e.preventDefault();
    const ok = await s.edit(id, (x) => {
      if (!v.name.trim()) throw new Error('A shop needs a name.');
      if (!v.offers.length) throw new Error('A shop sells at least one kind of thing.');
      x.name = v.name.trim();
      for (const [key, value] of [['url', link(v.url)], ['notes', v.notes.trim()]]) {
        if (value) x[key] = value;
        else delete x[key];
      }
      setTax(x, v.tax, v.rate);
      delete x.international;
      delete x.duty;
      if (v.where === 'international') {
        x.international = true;
        if (v.duty.trim()) x.duty = rateOf(v.duty, 'Enter the duty rate, such as 15%, or leave it blank.');
      }
      const shipping = fromOwn(v.taxShipping);
      if (shipping === undefined) delete x.taxShipping;
      else x.taxShipping = shipping;
      delete x.staleDays;
      if (v.stale === 'never') x.staleDays = 0;
      if (v.stale === 'days') {
        const n = Number(v.staleDays.trim());
        if (!Number.isInteger(n) || n < 1) throw new Error('Enter a whole number of days for old prices, such as 30.');
        x.staleDays = n;
      }
      const taxed = Object.fromEntries(Object.entries(v.taxed).filter(([, c]) => c !== 'default').map(([k, c]) => [k, fromOwn(c)]));
      if (Object.keys(taxed).length) x.taxed = taxed;
      else delete x.taxed;
      // Selling every kind is the same as saying nothing, so a new kind is sold too.
      if (v.offers.length === kinds.length) delete x.offers;
      else x.offers = kinds.filter((k) => v.offers.includes(k.id)).map((k) => k.id);
    });
    if (ok) onDone();
  };
  return (
    <form onSubmit={save} data-shop-form>
      <Stack gap="xs">
        <TextInput label="Name" name="name" value={v.name} onChange={set('name')} required />
        <TextInput label="Website" name="url" type="url" placeholder="https://" value={v.url} onChange={set('url')} />
        <Group gap="xs" grow align="flex-start">
          <NativeSelect label="Ships from" name="where" data={WHERE.map(([value, label]) => ({ value, label }))} value={v.where} onChange={set('where')} />
          {v.where === 'international' ? <TextInput label="Duty rate" name="duty" placeholder="15%" inputMode="decimal" value={v.duty} onChange={set('duty')} /> : null}
        </Group>
        <Group gap="xs" grow align="flex-start">
          <NativeSelect label="Tax" name="tax" data={taxKinds(s.settings).map(([value, label]) => ({ value, label }))} value={v.tax} onChange={set('tax')} />
          {v.tax === 'own' ? <TextInput label="Its rate" name="rate" placeholder="8%" inputMode="decimal" value={v.rate} onChange={set('rate')} /> : null}
        </Group>
        {kind === 'unset' ? (
          <Text size="xs" c="warn.8">
            This shop's tax wasn't set, so it has been counted at the home rate. Saving sets it.
          </Text>
        ) : null}
        {v.where === 'international' ? (
          <Text size="xs" c="dimmed">
            New prices here estimate duties and taxes from these rates until you enter the amounts from your cart.
          </Text>
        ) : null}
        <NativeSelect label="Tax on shipping" name="taxShipping" data={yesNo(s.settings.taxShipping === true)} value={v.taxShipping} onChange={set('taxShipping')} />
        <Group gap="xs" grow align="flex-start">
          <NativeSelect
            label="Mark prices old after"
            name="stale"
            data={[
              { value: 'default', label: `As in Settings (${staleDays(s.settings) ? `${staleDays(s.settings)} days` : 'never'})` },
              { value: 'days', label: 'Its own number of days' },
              { value: 'never', label: 'Never' },
            ]}
            value={v.stale}
            onChange={set('stale')}
          />
          {v.stale === 'days' ? <TextInput label="Days" name="staleDays" placeholder="30" inputMode="numeric" value={v.staleDays} onChange={set('staleDays')} /> : null}
        </Group>
        {kinds.length > 1 ? (
          <Stack gap={6} data-shop-kinds>
            <Text size="sm" fw={500}>
              What it sells
            </Text>
            {kinds.map((k) => (
              <Group key={k.id} gap="xs" wrap="nowrap" justify="space-between">
                <Checkbox
                  label={k.name}
                  checked={v.offers.includes(k.id)}
                  onChange={(e) => setV({ ...v, offers: e.currentTarget.checked ? [...v.offers, k.id] : v.offers.filter((o) => o !== k.id) })}
                  aria-label={`Sells ${k.name}`}
                  data-offers={k.id}
                />
                <NativeSelect
                  size="xs"
                  aria-label={`Tax on ${k.name}`}
                  data-taxed={k.id}
                  disabled={!v.offers.includes(k.id)}
                  data={[
                    { value: 'default', label: `Taxed as in Settings (${k.taxed ? 'yes' : 'no'})` },
                    { value: 'yes', label: 'Taxed' },
                    { value: 'no', label: 'Not taxed' },
                  ]}
                  value={v.taxed[k.id]}
                  onChange={(e) => setV({ ...v, taxed: { ...v.taxed, [k.id]: e.currentTarget.value } })}
                />
              </Group>
            ))}
          </Stack>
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
