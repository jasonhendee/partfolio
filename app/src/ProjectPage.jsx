// The project grid: parts down, shops across, each row's best price highlighted and every column totalled in the sticky header.
import { ActionIcon, Alert, Anchor, Badge, Button, CloseButton, Collapse, Divider, Group, Indicator, List, Menu, Popover, Stack, Table, Text, TextInput, Textarea, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconForms, IconNotes, IconReceipt, IconTruckDelivery, IconFold, IconArrowsMoveVertical, IconChevronDown, IconChevronRight, IconDotsVertical, IconGripVertical, IconLock, IconPackage, IconExternalLink, IconPlus, IconSearch, IconTrash, IconCheck, IconClock, IconClockCheck, IconFilter, IconFilterOff, IconBuildingStore, IconLayoutRows, IconTag, IconPin } from '@tabler/icons-react';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { Fragment, useEffect, useReducer, useRef, useState } from 'react';
import { PART, allParts, columnOrder, defaultKind, importCharges, delivery, expectedBy, kindOf, kindsOf, newId, offers, orderedParts, plan, projectOrders, round, staleDays } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { CustomCell, DateCell, openColumnsForm } from './Columns.jsx';
import { OrdersDrawer, openOrderForm, orderableParts } from './Orders.jsx';
import { SpendBar, SpendStat, shortMoney } from './SpendBar.jsx';
import { PartSheet, PhoneParts, ShopTotals } from './PhoneParts.jsx';
import { PriceForm } from './PriceForm.jsx';
import { ProjectSwitcher } from './ProjectSwitcher.jsx';
import { ago, Day, day, isStale, money, parseMoney, partMatcher, plural, sectionTermOf, taxLabel, termOf, today, when } from './format.js';
import { byShopName, createShop, shopFields } from './records.js';
import { FORM_WIDTH, PopupTitle, openDialog } from './Dialog.jsx';
import { CellInput, EditCell, Page, Problem, askConfirm, askForm, notify, usePage, usePhone } from './ui.jsx';

const findPart = (project, id) => allParts(project).find((x) => x.id === id);


async function loadProject(groupId, projectId) {
  const path = `projects/${groupId}/${projectId}`;
  // The list first: loading it moves any orders an older Partfolio left in project files.
  const list = await api.load('list');
  const [settings, shops, project, group, orders] = await Promise.all([api.load('settings'), api.load('shops'), api.load(path), api.load(`groups/${groupId}`), api.load('orders')]);
  if (!project) throw new Error('This project does not exist.');
  const modified = list.find((g) => g.id === groupId)?.projects.find((p) => p.id === projectId)?.modified;
  return { settings, shops, project, group, modified, list, orders: orders ?? {} };
}

// What each part has cost so far, from every order it is in.
function spentByPart(orders) {
  const spent = {};
  for (const order of orders) for (const item of order.items) spent[item.part] = round((spent[item.part] ?? 0) + item.qty * item.price);
  return spent;
}

export function ProjectPage({ groupId, projectId }) {
  const path = `projects/${groupId}/${projectId}`;
  const { data, error, act } = usePage(() => loadProject(groupId, projectId));
  const [editing, setEditing] = useState(null);
  const [ordersOpen, setOrdersOpen] = useState(false);
  // The one shop the orders panel shows, or '' for every shop.
  const [ordersShop, setOrdersShop] = useState('');
  const [, redraw] = useReducer((n) => n + 1, 0);
  const phone = usePhone();
  // Collapsed sections, by name, remembered per project in this browser.
  const [collapsed, setCollapsed] = useLocalStorage({ key: `partfolio-collapsed:${groupId}/${projectId}`, defaultValue: [] });
  const [query, setQuery] = useState('');
  // The legend entries picked to narrow the grid to ('best', 'ordered', 'received'); none shows every
  // row. Remembered in this browser for every project.
  const [picked, setPicked] = useLocalStorage({ key: 'partfolio-legend', defaultValue: [] });
  // The part or shop a link in the warnings asked to see: scrolled into view and flashed once it shows.
  const [revealing, setRevealing] = useState(null);
  useEffect(() => {
    if (!revealing) return;
    const el = document.querySelector(revealing.part ? `[data-part="${revealing.part}"]` : `th[data-shop="${revealing.shop}"], [data-shop-total="${revealing.shop}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    // A row flashes whole: every cell in the grid, the grip and all on a phone.
    const row = el.closest('.phone-line') ?? el;
    for (const target of row.tagName === 'TR' ? row.children : [row]) target.animate([{ backgroundColor: 'var(--mantine-color-warn-1)' }], { duration: 1800, easing: 'ease-in' });
  }, [revealing]);
  if (!data) return <Problem error={error} />;

  const { settings, shops, project, group, modified, list } = data;
  const ref = `${groupId}/${projectId}`;
  const orders = projectOrders(data.orders, ref);
  const result = plan(settings, shops, project, orders);
  const g = {
    settings,
    shops,
    project,
    result,
    phone,
    editing,
    setEditing,
    ref,
    orders,
    ordered: orderedParts(orders),
    spent: spentByPart(orders),
    columns: project.shops.filter((v) => shops[v]),
    order: columnOrder(project),
    term: termOf(project, settings),
    section: sectionTermOf(project, settings),
    custom: new Map((project.columns ?? []).map((c) => [c.id, c])),
    edit: (change) => act(() => api.edit(path, change)),
    editShops: (change) => act(() => api.edit('shops', change)),
    // Every order, by id, in orders.json: one order can hold parts from several projects.
    editOrders: (change) => act(() => api.edit('orders', (all) => (change(all ?? {}) ?? all ?? {}))),
    // The kinds a row here can be: those at least one of the project's shops sells.
    kinds: kindsOf(settings).filter((k) => !project.shops.some((id) => shops[id]) || project.shops.some((id) => shops[id] && offers(shops[id], k.id))),
    kindName: (id) => kindsOf(settings).find((k) => k.id === id)?.name ?? id,
    $: (n) => money(n, settings.currency),
    // Opens the orders panel, on one shop's orders when given one.
    showOrders: (shop = '') => {
      setOrdersShop(shop);
      setOrdersOpen(true);
    },
  };
  const { columns } = g;

  const addShop = async () => {
    const others = Object.entries(shops).filter(([id, v]) => !v.archived && !project.shops.includes(id)).sort(byShopName);
    const values = await askForm({
      icon: IconBuildingStore,
      title: 'Add a shop',
      submit: 'Add',
      fields: [
        {
          name: 'pick',
          label: 'Shop',
          type: 'select',
          value: others[0]?.[0] ?? '',
          options: [...others.map(([id, v]) => [id, v.name]), ['', 'New shop']],
        },
        ...shopFields(settings).map((f) => ({
          ...f,
          required: false,
          showIf: (v) => v.pick === '' && (!f.showIf || f.showIf(v)),
        })),
      ],
    });
    if (!values) return;
    await act(async () => {
      if (values.pick === '' && !values.name.trim()) throw new Error('A new shop needs a name.');
      const id = values.pick || (await createShop(values));
      await api.edit(path, (p) => void p.shops.push(id));
    });
  };

  const addSection = () =>
    act(async () => {
      const v = await askForm({
        icon: IconLayoutRows,
        title: `Add ${g.section.a}`,
        submit: 'Add',
        fields: [
          {
            name: 'name',
            label: project.sectionTerm ? 'Name' : 'Name, such as Brakes or Engine',
            required: true,
          },
        ],
      });
      if (v?.name.trim()) await api.edit(path, (p) => void p.sections.push({ name: v.name.trim(), parts: [] }));
    });

  // A dragged row leaves the table's layout, so its cells keep the widths they had in place.
  const cellsOf = (id) => [...document.querySelectorAll(`tr[data-part="${id}"] > td`)];
  const onBeforeCapture = ({ draggableId }) => {
    for (const td of cellsOf(draggableId)) td.style.width = td.style.minWidth = td.style.maxWidth = `${td.getBoundingClientRect().width}px`;
  };
  // Moves a part within or between sections. The page shows the new order at once, then saves it.
  const onDragEnd = ({ draggableId, source, destination }) => {
    for (const td of cellsOf(draggableId)) td.style.width = td.style.minWidth = td.style.maxWidth = '';
    if (!destination || (source.droppableId === destination.droppableId && source.index === destination.index)) return;
    const move = (p) => {
      const [part] = p.sections[source.droppableId].parts.splice(source.index, 1);
      p.sections[destination.droppableId].parts.splice(destination.index, 0, part);
    };
    move(structuredClone(project));
    g.edit(move);
    move(project);
    redraw();
  };
  const moveSection = (si, by) =>
    g.edit((p) => {
      const [section] = p.sections.splice(si, 1);
      p.sections.splice(si + by, 0, section);
    });

  // The project's tools: buttons on a wide screen, one menu on a phone.
  const actions = [
    {
      key: 'add-shop',
      label: 'Shop',
      icon: <IconPlus size={16} />,
      onClick: addShop,
    },
    {
      key: 'add-section',
      label: g.section.one,
      icon: <IconPlus size={16} />,
      onClick: addSection,
    },
    {
      key: 'columns',
      label: 'Fields',
      icon: <IconForms size={16} />,
      onClick: () => openColumnsForm(g),
    },
    {
      key: 'orders',
      label: `Orders (${g.orders.length})`,
      icon: <IconPackage size={16} />,
      onClick: () => g.showOrders(),
    },
  ];
  // On a phone, the legend's old-prices menu lives in the project menu instead.
  if (phone && oldPrices(g).length)
    actions.push({ key: 'all-current', label: `${plural(oldPrices(g).length, 'old price')} still current`, icon: <IconClockCheck size={16} />, onClick: () => markSeen(g) });
  const editingPart = editing && findPart(project, editing.part);
  // One button folds or unfolds every section: in the Name header on a wide screen, beside the search on a phone.
  const collapseAll = (size) => {
    if (!project.sections.length) return null;
    const allShut = project.sections.every((s) => collapsed.includes(s.name));
    const label = `${allShut ? 'Expand' : 'Collapse'} all ${g.section.words}`;
    return (
      <ActionIcon key="collapse-all" variant={size === 'sm' ? 'subtle' : 'default'} color="gray" size={size} aria-label={label} title={label} data-collapse-all onClick={() => setCollapsed(allShut ? [] : project.sections.map((s) => s.name))}>
        {allShut ? <IconArrowsMoveVertical size={size === 'sm' ? 15 : 18} /> : <IconFold size={size === 'sm' ? 15 : 18} />}
      </ActionIcon>
    );
  };
  const toggleSection = (name) => setCollapsed(collapsed.includes(name) ? collapsed.filter((n) => n !== name) : [...collapsed, name]);
  const renameSection = (si, text) => {
    const name = text.trim();
    const old = project.sections[si].name;
    if (!name || name === old) return;
    if (collapsed.includes(old)) setCollapsed(collapsed.map((n) => (n === old ? name : n)));
    return g.edit((p) => void (p.sections[si].name = name));
  };
  const typed = partMatcher(query);
  // Only entries the legend shows narrow the grid: not Received in a project with nothing received yet.
  const kinds = legendKinds(g);
  const only = kinds.filter((k) => picked.includes(k));
  const setOnly = (next) => setPicked([...picked.filter((k) => !kinds.includes(k)), ...next]);
  const kept = only.length > 0 && ((part) => only.includes(legendKind(part, g)));
  const matches = typed && kept ? (part, section) => typed(part, section) && kept(part) : typed || kept;
  const searching = Boolean(matches);
  // A section's parts that pass the search and the legend. Its rows show them unless it is folded; a
  // search typed into the box opens every section with a match, but the legend keeps the folding.
  const matching = (section) => (matches ? section.parts.filter((part) => matches(part, section.name)) : section.parts);
  const shownParts = (section) => (!typed && collapsed.includes(section.name) ? [] : matching(section));
  // Brings a part's row or a shop's column into view, opening its section and dropping a search or
  // legend filter that hides it.
  const reveal = (target) => {
    const section = target.part && project.sections.find((s) => s.parts.some((part) => part.id === target.part));
    if (section) {
      if (matches && !matches(findPart(project, target.part), section.name)) {
        setQuery('');
        setOnly([]);
      }
      if (collapsed.includes(section.name)) setCollapsed(collapsed.filter((n) => n !== section.name));
    }
    setRevealing({ ...target });
  };
  const $ = (n) => money(n, settings.currency);
  return (
    <Page
      crumb={
        <Anchor href="#/" size="sm" c="dimmed">
          Projects / {group?.name ?? groupId}
        </Anchor>
      }
      title={<ProjectTitle g={g} groupId={groupId} projectId={projectId} list={list} />}
      subtitle={[project.added && `Added ${day(project.added)}`, modified && `Modified ${when(modified)}`].filter(Boolean).join(' · ')}
      stats={<SpendStat $={$} spent={result.spent} remaining={result.remaining} />}
      tools={[
        // The search comes first; on a phone the fold button goes before it and the menu after.
        ...(phone ? [collapseAll('input-sm')] : []),
        <TextInput
          key="search"
          placeholder={`Search ${g.term.words}`}
          aria-label={`Search ${g.term.words} by name, part number, ${g.section.word} or your own fields`}
          leftSection={<IconSearch size={16} />}
          rightSection={query ? <CloseButton size="sm" aria-label="Clear search" data-clear-search onClick={() => setQuery('')} /> : null}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          data-search-box
          w={phone ? undefined : 220}
          flex={phone ? 1 : undefined}
          data-search
        />,
        ...(phone
          ? [
              <PhoneLegend key="legend" g={g} kinds={kinds} only={only} setOnly={setOnly} />,
              <Menu key="more" position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon variant="default" size="input-sm" aria-label="Project options" data-action="project-menu">
                    <IconDotsVertical size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  {actions.map((a) => (
                    <Menu.Item key={a.key} leftSection={a.icon} onClick={a.onClick} data-action={a.key}>
                      {a.label}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>,
            ]
          : actions.map((a) => (
              <Button key={a.key} variant="default" leftSection={a.icon} onClick={a.onClick} data-action={a.key}>
                {a.label}
              </Button>
            ))),
        phone ? null : <Legend key="legend" g={g} kinds={kinds} only={only} setOnly={setOnly} />,
      ]}
      after={
        <>
          <Warnings g={g} reveal={reveal} />
          {columns.length ? null : <Text c="dimmed">Add a shop to start entering prices.</Text>}
          {searching && !project.sections.some((s) => s.parts.some((part) => matches(part, s.name))) ? (
            <Text c="dimmed" data-no-match>
              {typed ? `No ${g.term.words} match "${query.trim()}".` : `No ${g.term.words} are ${only.map((k) => LEGEND_ROWS[k]).join(' or ')}.`}
            </Text>
          ) : null}
          {phone && <ShopTotals g={g} />}
        </>
      }
    >
      {phone ? (
        <DragDropContext onDragEnd={onDragEnd}>
          <PhoneParts
            g={g}
            shownParts={shownParts}
            matching={matching}
            searching={searching}
            collapsed={collapsed}
            toggle={toggleSection}
            moveSection={moveSection}
            rename={async (si) => {
              const v = await askForm({
                icon: IconLayoutRows,
                title: `Rename ${g.section.word}`,
                fields: [
                  {
                    name: 'name',
                    label: 'Name',
                    value: project.sections[si].name,
                    required: true,
                  },
                ],
              });
              if (v) renameSection(si, v.name);
            }}
          />
        </DragDropContext>
      ) : (
        <Table className="grid" stickyHeader verticalSpacing={0} horizontalSpacing={0} fz="sm" onKeyDown={onGridKey}>
          <Table.Thead>
            <Table.Tr className="heads">
              {g.order.map((key) => (
                <Fragment key={key}>
                  {key === 'name' ? (
                    <Table.Th className="col-name">
                      <Group gap={16} wrap="nowrap">
                        {collapseAll('sm')}
                        Name
                      </Group>
                    </Table.Th>
                  ) : key === 'shops' ? (
                    columns.map((v) => <ShopHead key={v} g={g} shop={v} />)
                  ) : key.startsWith('col:') ? (
                    <Table.Th className={g.custom.get(key.slice(4)).type === 'number' ? 'col-custom num' : 'col-custom'} data-column={key.slice(4)}>
                      {g.custom.get(key.slice(4)).name}
                    </Table.Th>
                  ) : (
                    <Table.Th className={HEAD_CLASS[key]}>{HEAD_TEXT[key]}</Table.Th>
                  )}
                </Fragment>
              ))}
              <Table.Th className="col-menu" />
            </Table.Tr>
          </Table.Thead>
          <DragDropContext onBeforeCapture={onBeforeCapture} onDragEnd={onDragEnd}>
            {project.sections.map((section, si) =>
              searching && !matching(section).length ? null : (
                <Droppable key={si} droppableId={String(si)}>
                  {(drop) => (
                    <Table.Tbody ref={drop.innerRef} {...drop.droppableProps} data-section={si}>
                      {/* A click anywhere on the row but its name and buttons folds or unfolds it. */}
                      <Table.Tr className="section" onClick={(e) => !e.target.closest('input, button, a') && toggleSection(section.name)} data-section-row={si} data-sticky>
                        <Table.Th colSpan={headSpan(g)}>
                          <Group gap="sm" wrap="nowrap" className="section-head">
                            <ActionIcon
                              variant="subtle"
                              color="gray"
                              size="sm"
                              aria-label={`${collapsed.includes(section.name) ? 'Expand' : 'Collapse'} ${section.name}`}
                              aria-expanded={!collapsed.includes(section.name)}
                              data-collapse={si}
                              onClick={() => toggleSection(section.name)}
                            >
                              {collapsed.includes(section.name) ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
                            </ActionIcon>
                            <EditCell value={section.name} inputClass="section-name" style={{ '--chars': section.name.length }} aria-label="Section name" onCommit={(text) => renameSection(si, text)} />
                            <Text size="xs" c="dimmed" className="nowrap">
                              {searching ? `${matching(section).length} of ${g.term.count(section.parts.length)}` : g.term.count(section.parts.length)}
                              <SectionTotal g={g} total={result.sections[si]} of={matching(section).length < section.parts.length ? section.parts.length : 0} />
                            </Text>
                            <Group gap={0} wrap="nowrap" className="section-tools">
                              {si > 0 && (
                                <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => moveSection(si, -1)} aria-label={`Move ${section.name} up`} title={`Move ${g.section.word} up`}>
                                  <IconArrowUp size={14} />
                                </ActionIcon>
                              )}
                              {si < project.sections.length - 1 && (
                                <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => moveSection(si, 1)} aria-label={`Move ${section.name} down`} title={`Move ${g.section.word} down`}>
                                  <IconArrowDown size={14} />
                                </ActionIcon>
                              )}
                            </Group>
                            {section.parts.length ? null : (
                              <Button size="compact-sm" variant="subtle" color="gray" className="section-tools" onClick={() => g.edit((p) => void p.sections.splice(si, 1))}>
                                Remove {g.section.word}
                              </Button>
                            )}
                          </Group>
                        </Table.Th>
                        <SectionSubtotals g={g} total={result.sections[si]} />
                      </Table.Tr>
                      {shownParts(section).map((part, pi) => (
                        <PartRow key={part.id} g={g} part={part} index={pi} locked={searching} />
                      ))}
                      {drop.placeholder}
                      {searching || collapsed.includes(section.name) ? null : <AddRow g={g} section={section} si={si} />}
                    </Table.Tbody>
                  )}
                </Droppable>
              ),
            )}
          </DragDropContext>
          <Table.Tfoot>
            <Table.Tr className="totals">
              {g.order.map((key) => (
                <Fragment key={key}>
                  {key === 'name' ? (
                    <Table.Th className="col-name" />
                  ) : key === 'shops' ? (
                    columns.map((v) => <ColumnTotal key={v} g={g} shop={v} />)
                  ) : key === 'best' || key === 'spent' ? (
                    <Total g={g} heading={key === 'best' ? 'Remaining' : 'Spent'} value={key === 'best' ? result.remaining : result.spent} pieces={(piece) => sumPiece(Object.values(key === 'best' ? result.shops : result.ordered), piece)} data-foot={key} />
                  ) : (
                    <Table.Td />
                  )}
                </Fragment>
              ))}
              <Table.Td />
            </Table.Tr>
          </Table.Tfoot>
        </Table>
      )}
      <OrdersDrawer g={g} opened={ordersOpen} onClose={() => setOrdersOpen(false)} only={ordersShop} setOnly={setOrdersShop} />
      {phone && <PartSheet g={g} part={editingPart} shop={editing?.shop} />}
    </Page>
  );
}

// Spreadsheet keys: arrows move between rows in the same column, Enter moves down after the cell saves.
function onGridKey(e) {
  const el = e.target;
  const col = el.dataset?.col;
  if (!col) return;
  const move = (dir) => {
    const same = [...e.currentTarget.querySelectorAll(`[data-col="${col}"]`)];
    same[same.indexOf(el) + dir]?.focus();
  };
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    move(e.key === 'ArrowDown' ? 1 : -1);
  } else if (e.key === 'Enter' && el.tagName === 'INPUT') {
    e.preventDefault();
    move(1);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && el.tagName === 'BUTTON') {
    const cells = [...el.closest('tr').querySelectorAll('[data-col]')];
    cells[cells.indexOf(el) + (e.key === 'ArrowRight' ? 1 : -1)]?.focus();
  }
}

const HEAD_CLASS = { partNumber: 'col-pn', qty: 'col-qty num', best: 'col-best num', spent: 'col-spent num', expected: 'col-date' };
const HEAD_TEXT = { partNumber: 'Part Number', qty: 'Qty', spent: 'Spent', best: 'Remaining', expected: 'Expected By' };

// A row's cells in column order, plus the trailing menu column. render(key) gives the cell for one
// column, or null for nothing there; neighbouring empty columns merge into one blank cell.
function rowCells(g, render, blank = {}) {
  const out = [];
  let width = 0;
  const flush = () => {
    if (width) out.push(<Table.Td key={`blank-${out.length}`} colSpan={width} {...blank} />);
    width = 0;
  };
  for (const key of [...g.order, 'menu']) {
    const cell = render(key);
    if (cell == null) width += key === 'shops' ? g.columns.length : 1;
    else {
      flush();
      out.push(<Fragment key={key}>{cell}</Fragment>);
    }
  }
  flush();
  return out;
}

// Prices still to buy at, by part and shop: only these can be confirmed or go stale.
const openPrices = (g, shop) => allParts(g.project).filter((part) => !g.ordered.has(part.id)).flatMap((part) => (shop ? [shop] : g.project.shops).filter((s) => part.prices?.[s]).map((s) => [part, s]));
export const oldPrices = (g) => openPrices(g).filter(([part, shop]) => isStale(part.prices[shop].seen, staleDays(g.settings, g.shops[shop])));

// Marks the open prices in this project, or at one shop, as seen today, once the owner has checked them.
export function markSeen(g, shop) {
  const marks = openPrices(g, shop).map(([part, s]) => [part.id, s]);
  if (!marks.length) return;
  const date = today();
  g.edit((p) => {
    const parts = new Map(allParts(p).map((x) => [x.id, x]));
    for (const [id, s] of marks) if (parts.get(id)?.prices?.[s]) parts.get(id).prices[s].seen = date;
  });
  notify(`${plural(marks.length, 'price')} marked as seen today. Press Cmd+Z to undo.`, 'info');
}

// What a section comes to, beside its part count.
// What a section's parts come to, beside its part count. While a search or the legend narrows the
// rows and hides some of its parts, `of` is how many it has, so "3 of 5 parts · $135.09 for all 5" says whose amount it is.
export function SectionTotal({ g, total, of }) {
  if (!total.amount) return null;
  return (
    <>
      {' · '}
      <span className="section-total" data-section-best>
        {g.$(total.amount)}
      </span>
      {of > 1 ? (of === 2 ? ' for both' : ` for all ${of}`) : null}
    </>
  );
}

// What a section has spent and has left, as the bar at the right of its heading, in whole dollars
// rounded up. A phone shortens thousands too.
// On a wide screen a section's heading row carries its subtotals in the Spent and Remaining
// columns, as the footer does for the project, each in its legend color and left out at $0. The
// heading spans every column before the first of them.
const SUBTOTAL_KEYS = ['spent', 'best'];
const keyWidth = (g, key) => (key === 'shops' ? g.columns.length : 1);
function headSpan(g) {
  const at = g.order.findIndex((key) => SUBTOTAL_KEYS.includes(key));
  return g.order.slice(0, at).reduce((n, key) => n + keyWidth(g, key), 0);
}
function SectionSubtotals({ g, total }) {
  const amounts = { spent: round(total.amount - total.remaining), best: total.remaining };
  const color = { spent: 'var(--ordered-text)', best: 'var(--best-text)' };
  const rest = g.order.slice(g.order.findIndex((key) => SUBTOTAL_KEYS.includes(key)));
  return rowCells({ ...g, order: rest }, (key) =>
    SUBTOTAL_KEYS.includes(key) ? (
      <Table.Td className="num pad">
        {Math.round(amounts[key] * 100) ? (
          <Text component="span" size="sm" fw={500} c={color[key]} className="tabular" data-section-sub={key}>
            {g.$(amounts[key])}
          </Text>
        ) : null}
      </Table.Td>
    ) : null,
  );
}

// On a phone, where the heading is narrow, a section shows its spent and remaining as a bar beside its name.
export function SectionBar({ g, total }) {
  if (!total.amount) return null;
  const show = (n) => shortMoney(Math.ceil(round(n)), g.settings.currency);
  return <SpendBar $={g.$} show={show} spent={round(total.amount - total.remaining)} remaining={total.remaining} w={92} style={{ flex: 'none' }} data-section-bar />;
}

// Which legend entry a row falls under: ordered (late too), received, or still needed (its best
// price marked in yellow). The legend lists them in that order, with spent first as the bars do.
const LEGEND = { ordered: 'Ordered', received: 'Received', best: 'Needed' };
const LEGEND_ROWS = { ordered: 'on order', received: 'received', best: 'still to buy' };
function legendKind(part, g) {
  const d = delivery(part, g.ordered, today());
  if (d) return d.state === 'received' ? 'received' : 'ordered';
  // Needed: still to buy, priced or not yet. A row with qty 0 is an alternative, so it is none of these.
  return g.result.best[part.id] || g.result.unpriced.includes(part.id) ? 'best' : null;
}

// The legend says what each shade means. Clicking entries narrows the grid to those rows, one kind
// or several; clicking a picked entry again drops it, and with none picked every row shows.
// The entries the legend shows: Received only once something has come.
const legendKinds = (g) => Object.keys(LEGEND).filter((k) => k !== 'received' || allParts(g.project).some((part) => legendKind(part, g) === 'received'));

const LegendChips = ({ g, kinds, only, setOnly }) =>
  kinds.map((k) => (
    <UnstyledButton
      key={k}
      className="legend-item"
      aria-pressed={only.includes(k)}
      title={only.includes(k) ? `Stop showing only ${g.term.words} ${LEGEND_ROWS[k]}` : `Show ${g.term.words} ${LEGEND_ROWS[k]}`}
      onClick={() => setOnly(only.includes(k) ? only.filter((x) => x !== k) : [...only, k])}
      data-legend={k}
      data-kind={k}
    >
      <span className={`swatch ${k === 'best' ? 'chosen' : k === 'ordered' ? 'bought' : 'received'}`}>{only.includes(k) ? <IconCheck size={10} stroke={3} /> : null}</span>
      {LEGEND[k]}
    </UnstyledButton>
  ));

// On a phone the legend's chips sit behind a filter button beside the search, which shows how many are picked.
function PhoneLegend({ g, kinds, only, setOnly }) {
  const [opened, setOpened] = useState(false);
  const label = only.length ? `Showing ${only.map((k) => LEGEND[k]).join(' and ')} only` : `Show only some ${g.term.words}`;
  return (
    <Popover position="bottom-end" shadow="md" withinPortal opened={opened} onChange={setOpened}>
      <Popover.Target>
        <Indicator label={only.length} size={16} offset={4} disabled={!only.length}>
          <ActionIcon variant={only.length ? 'light' : 'default'} size="input-sm" aria-label={label} title={label} onClick={() => setOpened(!opened)} data-action="legend">
            <IconFilter size={18} />
          </ActionIcon>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" align="flex-start" className="legend legend-phone" data-phone-legend>
          <Text size="xs" c="dimmed">
            Show only
          </Text>
          <LegendChips g={g} kinds={kinds} only={only} setOnly={setOnly} />
          {only.length ? (
            <>
              <Divider w="100%" />
              {/* Clearing is done with the menu, so it closes with it. */}
              <Button
                size="compact-sm"
                variant="subtle"
                color="gray"
                fullWidth
                justify="flex-start"
                leftSection={<IconFilterOff size={16} />}
                onClick={() => {
                  setOnly([]);
                  setOpened(false);
                }}
                data-legend-clear
              >
                Clear filter
              </Button>
            </>
          ) : null}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function Legend({ g, kinds, only, setOnly }) {
  const old = oldPrices(g).length;
  return (
    <Group gap={6} ml="auto" className="legend">
      <LegendChips g={g} kinds={kinds} only={only} setOnly={setOnly} />
      {old ? (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <UnstyledButton className="legend-old" data-old-prices={old}>
              <IconClock size={12} className="stale" />
              {plural(old, 'old price')}
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Not checked in a while</Menu.Label>
            <Menu.Item leftSection={<IconClockCheck size={14} />} onClick={() => markSeen(g)} data-all-current>
              All prices are still current
            </Menu.Item>
            <Menu.Item component="a" href="#/settings/prices">
              Change in Settings
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      ) : null}
    </Group>
  );
}

// The warnings, summed up as what is missing, such as "Missing 1 price and 2 tax rates". Clicking
// anywhere on that line lists each one, and each part or shop in the list is a link that brings its
// row or column into view. The list says what the plan's warnings say, from the ids it gives.
function Warnings({ g, reveal }) {
  const [open, setOpen] = useState(false);
  const { warnings, missing } = g.result;
  if (!warnings.length) return null;
  const counts = [plural(missing.prices.length, 'price'), plural(missing.taxRates.length, 'tax rate'), plural(missing.shops.length, 'shop')].filter((t) => !t.startsWith('0 '));
  const link = (label, target, key) => (
    <Anchor key={key} component="button" type="button" fz="sm" c="warn.9" underline="always" onClick={() => reveal(target)} data-reveal={key}>
      {label}
    </Anchor>
  );
  const names = missing.prices.map((id) => link(findPart(g.project, id)?.name || `Unnamed ${g.term.word}`, { part: id }, id));
  const items = [
    ...missing.shops.map((id) => [`shop-${id}`, `Shop "${id}" is not in shops.json.`]),
    ...(names.length ? [['prices', <>No price yet for {names.flatMap((n, i) => (i ? [', ', n] : [n]))}. Not counted in the total.</>]] : []),
    ...missing.taxRates.map((id) => [`tax-${id}`, <>{link(g.shops[id].name, { shop: id }, id)}: tax rate unknown, estimated at the home rate.</>]),
  ];
  return (
    <Alert color="warn" variant="light" p="xs" className="warnings">
      <UnstyledButton onClick={() => setOpen(!open)} aria-expanded={open} display="flex" w="100%" c="warn.9" data-warnings-toggle>
        <Group gap="sm" wrap="nowrap" w="100%">
          <IconAlertTriangle size={18} />
          <Text fw={600} fz="sm" inherit>
            {counts.length ? `Missing ${new Intl.ListFormat('en').format(counts)}` : plural(warnings.length, 'warning')}
          </Text>
          <IconChevronDown size={16} style={{ marginLeft: 'auto', transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
        </Group>
      </UnstyledButton>
      <Collapse expanded={open}>
        <List size="sm" mt={4} ml={30} c="warn.9">
          {items.map(([key, text]) => (
            <List.Item key={key}>{text}</List.Item>
          ))}
        </List>
      </Collapse>
    </Alert>
  );
}

function ShopHead({ g, shop }) {
  const v = g.shops[shop];
  const drag = useShopDrag(g, shop, 'th[data-shop]', 'x');
  return (
    <Table.Th className="col-shop num drag-shop" data-shop={shop} onPointerDown={(e) => !e.target.closest('button') && drag(e)}>
      <span title={taxLabel(v, g.settings)}>{v.name}</span>
      <ShopMenu g={g} shop={shop}>
        <ActionIcon variant="subtle" color="gray" size="sm" className="shop-menu" aria-label={`${v.name} options`} title={`${v.name} options`}>
          <IconDotsVertical size={16} />
        </ActionIcon>
      </ShopMenu>
    </Table.Th>
  );
}

// Moves a shop column before or after another.
export const moveShop = (g, shop, target, after) =>
  g.edit((p) => {
    const list = p.shops.filter((x) => x !== shop);
    list.splice(list.indexOf(target) + (after ? 1 : 0), 0, shop);
    p.shops = list;
  });

// Drags a shop to a new place: a column header sideways, or a phone's shop row up or down. The
// element under the pointer that matches `selector` and names another shop in data-shop is the
// target, and a line on its near side shows where the shop will land. Gives the pointerdown handler.
export function useShopDrag(g, shop, selector, axis) {
  return (e) => {
    if (e.button !== 0) return;
    const start = axis === 'x' ? e.clientX : e.clientY;
    let moved = false;
    let drop = null;
    const source = e.currentTarget;
    const clear = () => document.querySelectorAll('[data-drop]').forEach((el) => el.removeAttribute('data-drop'));
    const move = (m) => {
      const at = axis === 'x' ? m.clientX : m.clientY;
      if (!moved && Math.abs(at - start) < 6) return;
      moved = true;
      source.setAttribute('data-dragging', '');
      const el = document.elementFromPoint(m.clientX, m.clientY)?.closest(selector);
      clear();
      drop = null;
      if (!el || el.dataset.shop === shop) return;
      const r = el.getBoundingClientRect();
      const after = axis === 'x' ? at > r.left + r.width / 2 : at > r.top + r.height / 2;
      el.setAttribute('data-drop', after ? 'after' : 'before');
      drop = { target: el.dataset.shop, after };
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      source.removeAttribute('data-dragging');
      clear();
      if (drop) moveShop(g, shop, drop.target, drop.after);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
}

// A shop column's options, opened from its header, or from its total on a phone.
export function ShopMenu({ g, shop, children }) {
  const { shops, project } = g;
  const v = shops[shop];
  const setShipping = () => {
    const modalId = `shipping-${shop}`;
    openDialog('form', { modalId, icon: IconTruckDelivery, title: `Estimated shipping from ${v.name}`, children: <ShippingForm g={g} shop={shop} close={() => modals.close(modalId)} /> });
  };
  const orderable = orderableParts(g, shop).length > 0;
  const removeShop = async () => {
    const priced = allParts(project).filter((p) => p.prices?.[shop]).length;
    if (!(await askConfirm('Remove shop', `Remove ${v.name} from this project${priced ? ` and its ${priced} price(s)` : ''}?`, 'Remove'))) return;
    g.edit((p) => {
      p.shops = p.shops.filter((x) => x !== shop);
      for (const part of allParts(p)) {
        if (part.prices) delete part.prices[shop];
        if (part.pin === shop) delete part.pin;
      }
      if (p.shipping) delete p.shipping[shop];
    });
  };
  return (
    <Menu position="bottom-end" width={220} withinPortal>
      <Menu.Target>{children}</Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{[taxLabel(v, g.settings), orderable && project.shipping?.[shop] != null && `shipping ${g.$(project.shipping[shop])}`].filter(Boolean).join(' · ')}</Menu.Label>
        {orderable && (
          <Menu.Item onClick={setShipping} rightSection={<IconTruckDelivery size={14} />}>
            Estimate shipping
          </Menu.Item>
        )}
        {orderable && (
          <Menu.Item onClick={() => openOrderForm(g, shop)} rightSection={<IconReceipt size={14} />}>
            Record an order
          </Menu.Item>
        )}
        {g.orders.some((o) => o.shop === shop) ? (
          <Menu.Item onClick={() => g.showOrders(shop)} rightSection={<IconPackage size={14} />} data-shop-orders={shop}>
            Show orders
          </Menu.Item>
        ) : null}
        {openPrices(g, shop).length ? (
          <Menu.Item onClick={() => markSeen(g, shop)} rightSection={<IconClockCheck size={14} />} data-shop-current={shop}>
            Prices still current
          </Menu.Item>
        ) : null}
        {v.url && (
          <Menu.Item component="a" href={v.url} target="_blank" rel="noreferrer" rightSection={<IconExternalLink size={14} />}>
            Open website
          </Menu.Item>
        )}
        {(orderable || v.url || openPrices(g, shop).length > 0 || g.orders.some((o) => o.shop === shop)) && <Menu.Divider />}
        {g.orders.some((o) => o.shop === shop) ? (
          <Menu.Item disabled rightSection={<IconLock size={14} />} title={`${v.name} has orders in this project, so it stays.`}>
            Remove from project
          </Menu.Item>
        ) : (
          <Menu.Item color="red" rightSection={<IconTrash size={14} />} onClick={removeShop}>
            Remove from project
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

// What a shop comes to in this project: what its orders cost plus what is still to buy there.
export function shopTotal(g, shop) {
  const toBuy = g.result.shops[shop];
  const ordered = g.result.ordered[shop];
  const piece = (key) => round((toBuy?.[key] ?? 0) + (ordered?.[key] ?? 0));
  return {
    toBuy,
    ordered,
    total: piece('total'),
    piece,
    // The split between ordered and still to buy, when there are orders.
    split: ordered
      ? [
          [`Ordered (${plural(ordered.orders, 'order')})`, ordered.total],
          ['Still to buy', toBuy?.total ?? 0],
        ]
      : undefined,
  };
}

// A shop column's total, then the bar of what its orders cost and what is left to buy there. Pointing at
// the cell shows what the total is made of.
function ColumnTotal({ g, shop }) {
  const t = shopTotal(g, shop);
  if (!t.ordered && !t.toBuy) return <Table.Td className="num pad" />;
  return (
    <Total g={g} heading={g.shops[shop]?.name ?? shop} value={t.total} pieces={t.piece} split={t.split} data-foot={t.toBuy ? shop : undefined} data-foot-ordered={t.toBuy ? undefined : shop}>
      <ShopBar g={g} t={t} shop={shop} />
    </Total>
  );
}

export const ShopBar = ({ g, t, shop }) => (
  <SpendBar $={g.$} show={(n) => shortMoney(n, g.settings.currency)} spent={t.ordered?.total ?? 0} remaining={t.toBuy?.total ?? 0} data-shop-bar={shop} />
);

const sumPiece = (totals, piece) => round(totals.reduce((s, t) => s + t[piece], 0));

// A column's total, in its cell of the row pinned to the bottom of the grid, with anything to show
// beneath it. Pointing anywhere in the cell names the column,
// then lists what the total is made of: ordered and still to buy when there are orders, then parts,
// tax, duties and shipping, then the total itself.
function Total({ g, heading, value, pieces, split, children, ...attrs }) {
  const lines = PIECES.filter(([key]) => pieces(key));
  const line = (name, amount, { key, ...props } = {}) => (
    <Group key={key} justify="space-between" gap="xl" wrap="nowrap" {...props}>
      <span>{name}</span>
      <span className="tabular" data-amount>
        {g.$(amount)}
      </span>
    </Group>
  );
  const rule = <Divider color="dark.3" my={4} />;
  const label = (
    <Stack gap={2} data-breakdown>
      <Text size="sm" fw={600} mb={2}>
        {heading}
      </Text>
      {split ? (
        <>
          {split.map(([name, amount]) => line(name, amount, { key: name, 'data-split': name }))}
          {rule}
        </>
      ) : null}
      {lines.map(([key, name]) => line(key === 'subtotal' ? g.term.many : name, pieces(key), { key, 'data-piece': key }))}
      {rule}
      {line('Total', value, { fw: 600, 'data-total': true })}
    </Stack>
  );
  return (
    <Tooltip label={label} disabled={!lines.length} position="top-end" openDelay={150} withinPortal>
      <Table.Td className="num pad filled foot-total">
        {/* Room under the shop bars, clear of the sideways scroll bar along the grid's bottom edge. */}
        <Stack gap={4} align="stretch" pt={6} pb={10}>
          <span className="tabular" {...attrs}>
            {g.$(value)}
          </span>
          {children}
        </Stack>
      </Table.Td>
    </Tooltip>
  );
}

// What each column's total is made of. Duties only come from international shops.
const PIECES = [
  ['subtotal', 'Parts'],
  ['tax', 'Tax'],
  ['fees', 'Duties'],
  ['shipping', 'Shipping'],
];


// What the owner expects to pay a shop for shipping this project's order. It adds to the shop's
// column, and to its tax when the shop taxes shipping.
function ShippingForm({ g, shop, close }) {
  const v = g.shops[shop];
  const saved = g.project.shipping?.[shop];
  const [amount, setAmount] = useState(saved == null ? '' : String(saved));
  const symbol = new Intl.NumberFormat('en-US', { style: 'currency', currency: g.settings.currency ?? 'USD' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '$';
  const write = (typed) => {
    close();
    g.edit((p) => saveShipping(p, shop, typed));
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        write(amount);
      }}
      data-shipping-form
    >
      <Stack gap="sm">
        <TextInput
          name="amount"
          aria-label="Estimated shipping"
          leftSection={symbol}
          placeholder="0.00"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.currentTarget.value)}
          data-autofocus
        />
        <Group justify="space-between" gap="xs" mt="xs">
          {saved != null ? (
            <Button variant="subtle" color="red" onClick={() => write('')} data-remove-shipping>
              Remove
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" data-submit>
              Save
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}

function saveShipping(p, shop, typed) {
  const amount = parseMoney(typed);
  p.shipping ??= {};
  if (amount === undefined) delete p.shipping[shop];
  else p.shipping[shop] = amount;
  if (!Object.keys(p.shipping).length) delete p.shipping;
}

const Tag = ({ color, children, ...props }) => (
  <Badge size="sm" radius="sm" variant="light" color={color} tt="none" fw={600} data-tag {...props}>
    {children}
  </Badge>
);

function PartRow({ g, part, index, locked }) {
  const { columns, ordered } = g;
  const cls = ['part', part.qty === 0 && 'zero', ordered.has(part.id) && 'is-ordered'].filter(Boolean).join(' ');
  const field = (key, label, inputClass) => (
    <EditCell
      value={part[key]}
      inputClass={inputClass}
      aria-label={`${label} of ${part.name}`}
      inputMode={key === 'qty' ? 'numeric' : undefined}
      data-col={key}
      data-key={`${part.id}:${key}`}
      onCommit={(typed) =>
        g.edit((p) => {
          const target = findPart(p, part.id);
          const raw = typed.trim();
          if (key === 'qty') {
            if (!/^\d+$/.test(raw)) throw new Error(`Quantity must be a whole number. Use 0 to keep ${g.term.a} as an alternative.`);
            target.qty = Number(raw);
          } else if (key === 'name' && !raw) throw new Error(`${g.term.A} needs a name.`);
          else if (raw) target[key] = raw;
          else delete target[key];
        })
      }
    />
  );
  const remove = async () => {
    if (await askConfirm(`Delete ${g.term.word}`, `Delete "${part.name}"?`, 'Delete')) g.edit((p) => p.sections.forEach((s) => (s.parts = s.parts.filter((x) => x.id !== part.id))));
  };
  return (
    <Draggable draggableId={part.id} index={index} isDragDisabled={locked}>
      {(drag, snap) => (
        <Table.Tr ref={drag.innerRef} {...drag.draggableProps} className={snap.isDragging ? `${cls} dragging` : cls} data-part={part.id}>
          {rowCells(g, (key) => {
            if (key === 'name')
              return (
                <Table.Td className="col-name">
                  <Group gap={0} wrap="nowrap">
                    <span {...drag.dragHandleProps} className="grip" data-off={locked || undefined} aria-label={`Drag ${part.name} to move it`} title="Drag to move">
                      <IconGripVertical size={14} />
                    </span>
                    {field('name', 'Name')}
                    <KindTag g={g} part={part} />
                    <NotesButton g={g} part={part} />
                  </Group>
                </Table.Td>
              );
            if (key === 'partNumber') return <Table.Td>{field('partNumber', 'Part number', 'mono')}</Table.Td>;
            if (key === 'qty') return <Table.Td>{field('qty', 'Quantity', 'num')}</Table.Td>;
            if (key === 'shops') return columns.map((v) => <PriceCell key={v} g={g} part={part} shop={v} />);
            if (key === 'best') return <BestCell g={g} part={part} />;
            if (key === 'spent') return <Table.Td className="num pad spent">{g.spent[part.id] != null ? g.$(g.spent[part.id]) : ''}</Table.Td>;
            if (key === 'expected') {
              // Only an ordered row has a date: the day its line in the order should arrive. Once received, the cell says when.
              const d = delivery(part, ordered, today());
              if (!d) return <Table.Td data-key={`${part.id}:expected`} />;
              if (d.state === 'received')
                return (
                  <Table.Td className="pad received-on" data-key={`${part.id}:expected`} title={`Received ${day(d.date)}. Change it in the order.`}>
                    ✓ {Day(d.date)}
                  </Table.Td>
                );
              return (
                <Table.Td className={d.state === 'late' ? 'late' : undefined}>
                  <DateCell
                    value={expectedBy(part, ordered)}
                    label={`expected by date of ${part.name}`}
                    clearable={Boolean(d.date)}
                    data-col="expected"
                    data-key={`${part.id}:expected`}
                    onChange={(date) => setExpected(g, part.id, date)}
                  />
                </Table.Td>
              );
            }
            if (key.startsWith('col:')) return <CustomCell g={g} part={part} column={g.custom.get(key.slice(4))} />;
            return (
              <Table.Td className="col-menu">
                <RowMenu g={g} part={part} onDelete={ordered.has(part.id) ? null : remove} />
              </Table.Td>
            );
          })}
        </Table.Tr>
      )}
    </Draggable>
  );
}

// A part's notes, from a note button in its name cell. It shows when a part has notes, and
// on the row being pointed at or used so notes can be added.
function NotesButton({ g, part }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  // Whether the editor has just opened, so its first focus selects the notes.
  const fresh = useRef(false);
  const has = Boolean(part.notes);
  const write = (notes) => {
    setOpen(false);
    g.edit((p) => {
      const target = findPart(p, part.id);
      if (notes) target.notes = notes;
      else delete target.notes;
    });
  };
  const save = (e) => {
    e.preventDefault();
    write(text.trim());
  };
  return (
    <Popover opened={open} onChange={setOpen} width={FORM_WIDTH} position="bottom-start" shadow="md" trapFocus returnFocus withinPortal>
      <Popover.Target>
        <ActionIcon
          variant="subtle"
          color={has ? 'blue' : 'gray'}
          size="sm"
          className={has ? 'notes-button has-notes' : 'notes-button'}
          aria-label={has ? `Notes on ${part.name}: ${part.notes}` : `Add notes to ${part.name}`}
          title={part.notes || 'Add notes'}
          data-notes={part.id}
          onClick={() => {
            setText(part.notes ?? '');
            fresh.current = !open;
            setOpen(!open);
          }}
        >
          <IconNotes size={15} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <PopupTitle icon={IconNotes}>
          <div>
            <Text fw={700}>Notes</Text>
            <Text size="xs" c="dimmed" fw={400}>
              {part.name}
            </Text>
          </div>
        </PopupTitle>
        <form onSubmit={save} aria-label={`Notes on ${part.name}`}>
          <Stack gap="xs">
            <Textarea
              aria-label={`Notes on ${part.name}`}
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              // Opening selects the notes, ready to copy or type over; focusing it again later doesn't.
              onFocus={(e) => fresh.current && ((fresh.current = false), e.currentTarget.select())}
              autosize
              minRows={3}
              maxRows={10}
              data-autofocus
            />
            <Group gap={4} justify="flex-end" wrap="nowrap">
              {has ? (
                <Button size="xs" variant="subtle" color="red" onClick={() => write('')} data-remove-notes>
                  Remove
                </Button>
              ) : null}
              <Button size="xs" type="submit" data-submit>
                Save
              </Button>
            </Group>
          </Stack>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
}

// What an international shop adds to one listing: its duties and taxes, and whether the shop's rates estimated them.
export function priceCharges(g, part, shop) {
  const price = part.prices?.[shop];
  if (!price || g.shops[shop]?.international !== true) return { extra: 0, estimated: false };
  const { duties, taxes, estimated } = importCharges(g.settings, g.shops[shop], price, kindOf(part));
  return { extra: round(duties + taxes), estimated };
}

// A clock beside a price not seen in a while, so it gets checked before ordering. Ordered prices are what was paid, so they never go stale.
export const StaleMark = ({ g, shop, seen, locked }) =>
  !locked && isStale(seen, staleDays(g.settings, g.shops[shop])) ? (
    <IconClock size={11} className="stale" data-stale title={`Price seen ${ago(seen)}. Check it before ordering.`} aria-label={`seen ${ago(seen)}`} />
  ) : null;

const PriceTitle = ({ part, shop }) => (
  <PopupTitle icon={IconTag}>
    <div>
      <Text fw={700}>{part.name}</Text>
      <Text size="xs" c="dimmed" fw={400}>
        {shop.name}
      </Text>
    </div>
  </PopupTitle>
);

function PriceCell({ g, part, shop }) {
  const price = part.prices?.[shop];
  const charges = priceCharges(g, part, shop);
  // The shop an ordered part was bought from opens its order; every other shop's price stays editable.
  const order = g.ordered.get(part.id);
  const bought = order?.shop === shop;
  const open = !bought && g.editing?.part === part.id && g.editing.shop === shop;
  const received = bought && delivery(part, g.ordered, today())?.state === 'received';
  const cls = ['price', g.result.best[part.id]?.shop === shop && 'chosen', bought && 'bought', received && 'received'].filter(Boolean).join(' ');
  // When the price box closes, the cell keeps the focus, so Enter opens it again and the arrows move on.
  const cell = useRef(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const lost = (el) => !el || el === document.body || el.closest('.mantine-Popover-dropdown');
    if (wasOpen.current && !open && lost(document.activeElement)) cell.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return (
    <Table.Td className={cls}>
      <Popover opened={open && !g.phone} onChange={(o) => o || g.setEditing(null)} width={FORM_WIDTH} position="bottom-start" shadow="md" trapFocus returnFocus withinPortal>
        <Popover.Target>
          <UnstyledButton
            ref={cell}
            className="cell num"
            data-col={`v:${shop}`}
            data-key={`${part.id}:v:${shop}`}
            aria-label={`${g.shops[shop].name} price of ${part.name}`}
            title={[price?.pack && `${g.$(price.price)} for a set of ${price.pack}`, bought && `Ordered here ${day(order.date)}. Open the order`].filter(Boolean).join('. ') || undefined}
            data-opens-order={bought || undefined}
            onClick={() => (bought ? openOrderForm(g, order.shop, order) : g.setEditing(open ? null : { part: part.id, shop }))}
            onKeyDown={(e) => open && e.key === 'Escape' && g.setEditing(null)}
          >
            {price ? g.$(price.price) : ''}
            {charges.extra ? (
              <small className="extra" data-charges={charges.estimated ? 'estimated' : 'entered'} title={charges.estimated ? "Duties and taxes estimated from the shop's rates. Enter the amounts from your cart to check them." : 'Duties and taxes'}>
                +{g.$(charges.extra)}
                {charges.estimated ? ' est.' : ''}
              </small>
            ) : null}
            {price?.pack ? (
              <small className="extra" data-pack>
                /{price.pack}
              </small>
            ) : null}
            {pinnedHere(g, part, shop) ? <IconPin size={12} className="pin" title="Pinned: bought here even when another shop is cheaper" data-pinned /> : null}
            <StaleMark g={g} shop={shop} seen={price?.seen} locked={Boolean(order)} />
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown>
          <PriceTitle part={part} shop={g.shops[shop]} />
          <PriceForm g={g} part={part} shop={shop} />
        </Popover.Dropdown>
      </Popover>
      {price?.url && (
        <a className="link" href={price.url} target="_blank" rel="noreferrer" title="Open listing" aria-label="Open listing">
          <IconExternalLink size={12} />
        </a>
      )}
    </Table.Td>
  );
}

// Whether a part still to buy is pinned to this shop, and what pinning it costs, to say where it shows.
export const pinnedHere = (g, part, shop) => part.pin === shop && Boolean(g.result.best[part.id]?.pinned);
export const pinCost = (g, best) => (best.cheapest ? `${g.shops[best.cheapest.shop].name} would be ${g.$(best.cheapest.amount)}, ${g.$(best.amount - best.cheapest.amount)} less.` : '');
export const pinTitle = (g, best) => `Pinned to ${g.shops[best.shop].name}. ${pinCost(g, best)}`.trim();

// An ordered part's tag: ordered (violet), late (the warning color) or received (green), as in styles.css. It opens the order.
export const DELIVERY = { ordered: 'violet', late: 'warn', received: 'green' };
export function deliveryTitle(part, g) {
  const order = g.ordered.get(part.id);
  const d = delivery(part, g.ordered, today());
  const when = d.state === 'received' ? `, received ${day(d.date)}` : d.date ? `, expected ${day(d.date)}` : '';
  return `Ordered ${day(order.date)}${order.order ? ` (order ${order.order})` : ''}${when}. Open the order.`;
}
function DeliveryTag({ g, part, order }) {
  const d = delivery(part, g.ordered, today());
  return (
    <Tag color={DELIVERY[d.state]} component="button" onClick={() => openOrderForm(g, order.shop, order)} style={{ cursor: 'pointer' }} title={deliveryTitle(part, g)} data-open-order={part.id} data-delivery={d.state}>
      {d.state === 'received' ? '✓ ' : ''}
      {d.state}
    </Tag>
  );
}

function BestCell({ g, part }) {
  const best = g.result.best[part.id];
  let content = null;
  const order = g.ordered.get(part.id);
  if (order)
    content = (
      <Group justify="space-between" gap="sm" wrap="nowrap" preventGrowOverflow={false}>
        <Text span size="xs" c="dimmed" truncate data-ordered-at>
          {g.shops[order.shop]?.name ?? order.shop}
        </Text>
        <DeliveryTag g={g} part={part} order={order} />
      </Group>
    );
  else if (g.result.unpriced.includes(part.id)) content = <Tag color="warn">no price</Tag>;
  else if (best) {
    // How soon it would come, when the shop says, so a slower cheap shop can lose to a quicker one.
    const days = part.prices?.[best.shop]?.days;
    content = (
      <Group justify="space-between" gap="sm" wrap="nowrap" preventGrowOverflow={false} title={[best.pinned && pinTitle(g, best), days != null && `${g.shops[best.shop].name}: arrives in ${plural(days, 'day')}`].filter(Boolean).join(' ') || undefined} data-arrives={days} data-best-pinned={best.pinned || undefined}>
        <Text span size="xs" c="dimmed">
          {best.pinned ? <IconPin size={11} style={{ verticalAlign: -1, marginRight: 2 }} /> : null}
          {g.shops[best.shop].name}
        </Text>
        <span className="tabular">{g.$(best.amount)}</span>
      </Group>
    );
  }
  return <Table.Td className="best pad">{content}</Table.Td>;
}

// Adds a part to a section from typed text. Gives the new part's id, or nothing if it wasn't added.
// The day an ordered part should arrive, kept on its line in the order.
export const setExpected = (g, partId, date) =>
  g.editOrders((all) => {
    const id = g.ordered.get(partId)?.id;
    const item = all[id]?.items.find((i) => i.project === g.ref && i.part === partId);
    if (!item) return;
    if (date) item.expected = date;
    else delete item.expected;
  });

// A row's kind, saved only when it isn't a part.
export const setKind = (g, partId, kind) =>
  g.edit((p) => {
    const target = findPart(p, partId);
    if (kind === PART.id) delete target.kind;
    else target.kind = kind;
  });

// A small tag for a row that isn't a part, such as Service.
export const KindTag = ({ g, part }) =>
  kindOf(part) === PART.id ? null : (
    <Badge size="xs" variant="light" color="grape" tt="none" className="kind-tag" data-kind-tag={kindOf(part)}>
      {g.kindName(kindOf(part))}
    </Badge>
  );

// New rows start as the default kind from Settings, if this project's shops sell it.
const newKind = (g) => {
  const wanted = defaultKind(g.settings);
  return g.kinds.some((k) => k.id === wanted) ? wanted : PART.id;
};

export async function addPart(g, si, { name, partNumber = '', qty = '' }) {
  const id = newId(allParts(g.project).map((x) => x.id));
  const added = await g.edit((p) => {
    const part = {
      id: allParts(p).some((x) => x.id === id) ? newId(allParts(p).map((x) => x.id)) : id,
      name: name.trim(),
      qty: /^\d+$/.test(qty.trim()) ? Number(qty.trim()) : 1,
      prices: {},
    };
    if (partNumber.trim()) part.partNumber = partNumber.trim();
    if (newKind(g) !== PART.id) part.kind = newKind(g);
    p.sections[si].parts.push(part);
  });
  return added ? id : undefined;
}

function AddRow({ g, section, si }) {
  const blank = { name: '', partNumber: '', qty: '1' };
  const [v, setV] = useState(blank);
  const input = (key, props) => <CellInput value={v[key]} onChange={(e) => setV({ ...v, [key]: e.currentTarget.value })} data-dirty={v[key] !== blank[key] || undefined} {...props} />;
  // Saves the new part on Enter, when focus leaves the row with a name typed, or when a
  // shop's price cell is clicked. Gives the new part's id, or nothing if it wasn't added.
  const add = async () => {
    if (!v.name.trim()) return;
    setV(blank);
    const id = await addPart(g, si, v);
    if (!id) setV(v);
    return id;
  };
  // Clicking a shop's empty price cell adds the part from what is typed, then opens that price's editor.
  const addPrice = async (shop, e) => {
    if (!v.name.trim()) return e.currentTarget.closest('tr').querySelector('input').focus();
    const id = await add();
    if (id) g.setEditing({ part: id, shop });
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.currentTarget.querySelector('input').focus();
    add();
  };
  const onBlur = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) add();
  };
  return (
    <Table.Tr className="add-row" onKeyDown={onKeyDown} onBlur={onBlur}>
      {rowCells(g, (key) =>
        key === 'name' ? (
          <Table.Td className="col-name">
            {input('name', {
              placeholder: `+ ${g.term.one}`,
              'aria-label': `New ${g.term.word} name in ${section.name}`,
            })}
          </Table.Td>
        ) : key === 'partNumber' ? (
          <Table.Td>{input('partNumber', { placeholder: 'Part number', 'aria-label': `New ${g.term.word} number in ${section.name}`, inputClass: 'mono' })}</Table.Td>
        ) : key === 'qty' ? (
          <Table.Td>{input('qty', { inputMode: 'numeric', 'aria-label': `New ${g.term.word} quantity in ${section.name}`, inputClass: 'num' })}</Table.Td>
        ) : key === 'shops' ? (
          g.columns.map((shop) => (
            <Table.Td key={shop} className="price">
              <UnstyledButton
                className="cell num"
                aria-label={`Add this ${g.term.word} with a ${g.shops[shop].name} price`}
                data-add-price={shop}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => addPrice(shop, e)}
              />
            </Table.Td>
          ))
        ) : null,
      )}
    </Table.Tr>
  );
}

// The project's name, renamed by clicking it, and a picker for every other project.
function ProjectTitle({ g, groupId, projectId, list }) {
  const [draft, setDraft] = useState(null);
  const name = g.project.name;
  const commit = () => {
    const text = draft?.trim();
    setDraft(null);
    if (text && text !== name) g.edit((p) => void (p.name = text));
  };
  return (
    <Group gap={4} wrap="nowrap" preventGrowOverflow={false} className="project-title">
      <Title order={1} size="h3" className="title-name">
        {draft == null ? (
          <UnstyledButton className="title-button" title="Rename" aria-label={`Rename ${name}`} data-project-title onClick={() => setDraft(name)}>
            {name}
          </UnstyledButton>
        ) : (
          <TextInput
            className="title-input"
            aria-label="Project name"
            data-project-title-input
            style={{ width: `calc(${Math.max(draft.length, 8)}ch + 24px)`, maxWidth: '100%' }}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
        )}
      </Title>
      <ProjectSwitcher list={list} current={`${groupId}/${projectId}`} />
    </Group>
  );
}

// A row's menu: recording an order at its cheapest shop, its kind when there is a choice, and Delete,
// which an ordered row doesn't offer.
function RowMenu({ g, part, onDelete }) {
  const kinds = g.kinds.some((k) => k.id === kindOf(part)) ? g.kinds : [...g.kinds, { id: kindOf(part), name: g.kindName(kindOf(part)) }];
  const best = g.result.best[part.id]?.shop;
  if (kinds.length < 2 && !onDelete && !best) return null;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label={`${part.name} options`} data-row-menu={part.id}>
          <IconDotsVertical size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {best ? (
          <Menu.Item onClick={() => openOrderForm(g, best, null, part)} rightSection={<IconReceipt size={14} />} data-row-order={part.id}>
            Record order at {g.shops[best].name}
          </Menu.Item>
        ) : null}
        {best && kinds.length > 1 ? <Menu.Divider /> : null}
        {kinds.length > 1 ? (
          <>
            <Menu.Label>Kind</Menu.Label>
            {kinds.map((k) => (
              <Menu.Item key={k.id} onClick={() => k.id !== kindOf(part) && setKind(g, part.id, k.id)} rightSection={k.id === kindOf(part) ? <IconCheck size={14} /> : null} data-set-kind={k.id}>
                {k.name}
              </Menu.Item>
            ))}
          </>
        ) : null}
        {(best || kinds.length > 1) && onDelete ? <Menu.Divider /> : null}
        {onDelete ? (
          <Menu.Item color="red" onClick={onDelete} rightSection={<IconTrash size={14} />} aria-label={`Delete ${part.name}`}>
            Delete
          </Menu.Item>
        ) : null}
      </Menu.Dropdown>
    </Menu>
  );
}
