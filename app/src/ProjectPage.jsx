// The project grid: parts down, shops across, each row's best price highlighted and every column totalled in the sticky header.
import { ActionIcon, Alert, Anchor, Badge, Button, CloseButton, Collapse, Drawer, Group, List, Menu, Popover, Table, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useLocalStorage, useMediaQuery } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconColumns, IconChevronDown, IconChevronRight, IconDots, IconGripVertical, IconLock, IconPackage, IconExternalLink, IconPlus, IconSearch, IconTrash, IconCircleCheck } from '@tabler/icons-react';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { Fragment, useReducer, useState } from 'react';
import { allParts, columnOrder, newId, orderedParts, plan, round } from '../../lib/garage.mjs';
import * as api from './api.js';
import { CustomCell, DateCell, openColumnsForm } from './Columns.jsx';
import { OrdersDrawer, openOrderForm, orderableParts } from './Orders.jsx';
import { PriceForm } from './PriceForm.jsx';
import { day, money, parseMoney, plural, taxLabel, when } from './format.js';
import { byShopName, createShop, shopFields } from './records.js';
import { CellInput, EditCell, Page, Problem, Stat, askConfirm, askForm, usePage } from './ui.jsx';

const findPart = (project, id) => allParts(project).find((x) => x.id === id);

// A test for parts matching every word typed, in the description, part number or a custom column.
// Dashes and spaces are ignored, so 4851060121 finds 48510-60121. Null when nothing is typed.
const squash = (text) => String(text ?? '').toLowerCase().replace(/[\s-]/g, '');
function partMatcher(query) {
  const words = query.split(/\s+/).map(squash).filter(Boolean);
  if (!words.length) return null;
  return (part) => {
    const fields = [part.name, part.partNumber, ...Object.values(part.fields ?? {}).filter((v) => v !== true)].map(squash);
    return words.every((w) => fields.some((f) => f.includes(w)));
  };
}

async function loadProject(groupId, projectId) {
  const path = `projects/${groupId}/${projectId}`;
  const [garage, shops, project, group, list] = await Promise.all([api.load('garage'), api.load('shops'), api.load(path), api.load(`groups/${groupId}`), api.load('list')]);
  if (!project) throw new Error('This project does not exist.');
  const modified = list.find((g) => g.id === groupId)?.projects.find((p) => p.id === projectId)?.modified;
  return { garage, shops, project, group, modified };
}

// What each part has cost so far, from every order it is in.
function spentByPart(project) {
  const spent = {};
  for (const order of project.orders ?? []) for (const item of order.items) spent[item.part] = round((spent[item.part] ?? 0) + item.qty * item.price);
  return spent;
}

export function ProjectPage({ groupId, projectId }) {
  const path = `projects/${groupId}/${projectId}`;
  const { data, error, act } = usePage(() => loadProject(groupId, projectId));
  const [editing, setEditing] = useState(null);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [, redraw] = useReducer((n) => n + 1, 0);
  const phone = useMediaQuery('(max-width: 720px)');
  // Collapsed sections, by name, remembered per project in this browser.
  const [collapsed, setCollapsed] = useLocalStorage({ key: `garage-collapsed:${groupId}/${projectId}`, defaultValue: [] });
  const [query, setQuery] = useState('');
  if (!data) return <Problem error={error} />;

  const { garage, shops, project, group, modified } = data;
  const result = plan(garage, shops, project);
  const g = {
    garage,
    shops,
    project,
    result,
    phone,
    editing,
    setEditing,
    ordered: orderedParts(project),
    spent: spentByPart(project),
    columns: project.shops.filter((v) => shops[v]),
    order: columnOrder(project),
    custom: new Map((project.columns ?? []).map((c) => [c.id, c])),
    edit: (change) => act(() => api.edit(path, change)),
    $: (n) => money(n, garage.currency),
    showOrders: () => setOrdersOpen(true),
  };
  const { columns } = g;

  const addShop = async () => {
    const others = Object.entries(shops).filter(([id, v]) => !v.archived && !project.shops.includes(id)).sort(byShopName);
    const values = await askForm({
      title: 'Add a shop column',
      submit: 'Add',
      fields: [
        { name: 'pick', label: 'Shop', type: 'select', value: others[0]?.[0] ?? '', options: [...others.map(([id, v]) => [id, v.name]), ['', 'New shop']] },
        ...shopFields().map((f) => ({ ...f, required: false, showIf: (v) => v.pick === '' && (!f.showIf || f.showIf(v)) })),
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
      const v = await askForm({ title: 'New section', submit: 'Add', fields: [{ name: 'name', label: 'Name, such as Brakes or Engine', required: true }] });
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

  const editingPart = editing && findPart(project, editing.part);
  const matches = partMatcher(query);
  const searching = Boolean(matches);
  const shownParts = (section) => (matches ? section.parts.filter(matches) : collapsed.includes(section.name) ? [] : section.parts);
  const $ = (n) => money(n, garage.currency);
  return (
    <Page
      crumb={
        <Anchor href="#/" size="sm" c="dimmed">
          Projects / {group?.name ?? groupId}
        </Anchor>
      }
      title={project.name}
      subtitle={[project.added && `Added ${day(project.added)}`, modified && `Modified ${when(modified)}`].filter(Boolean).join(' · ')}
      stats={[<Stat key="r" label="Remaining" value={$(result.remaining)} main data-remaining />, <Stat key="s" label="Spent" value={$(result.spent)} data-spent />]}
      tools={[
        <Button key="shop" variant="default" leftSection={<IconPlus size={16} />} onClick={addShop} data-action="add-shop">
          Shop
        </Button>,
        <Button key="section" variant="default" leftSection={<IconPlus size={16} />} onClick={addSection} data-action="add-section">
          Section
        </Button>,
        <Button key="columns" variant="default" leftSection={<IconColumns size={16} />} onClick={() => openColumnsForm(g)} data-action="columns">
          Columns
        </Button>,
        <Button key="orders" variant="default" leftSection={<IconPackage size={16} />} onClick={() => setOrdersOpen(true)} data-action="orders">
          Orders ({project.orders?.length ?? 0})
        </Button>,
        <TextInput
          key="search"
          placeholder="Search parts"
          aria-label="Search parts by description, part number or your own columns"
          leftSection={<IconSearch size={16} />}
          rightSection={query ? <CloseButton size="sm" aria-label="Clear search" data-clear-search onClick={() => setQuery('')} /> : null}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          w={220}
          data-search
        />,
        <Legend key="legend" />,
      ]}
      after={
        <>
          <Warnings warnings={result.warnings} />
          {columns.length ? null : <Text c="dimmed">Add a shop to start entering prices.</Text>}
          {searching && !allParts(project).some(matches) ? <Text c="dimmed" data-no-match>No parts match "{query.trim()}".</Text> : null}
        </>
      }
    >
      <Table className="grid" stickyHeader verticalSpacing={0} horizontalSpacing={0} fz="sm" onKeyDown={onGridKey}>
        <Table.Thead>
          <Totals g={g} />
          <Table.Tr className="heads">
            {g.order.map((key) => (
              <Fragment key={key}>
                {key === 'name' ? (
                  <Table.Th className="col-name">
                    <Group gap={4} wrap="nowrap">
                      {project.sections.length > 0 &&
                        (() => {
                          const allShut = project.sections.every((s) => collapsed.includes(s.name));
                          const label = allShut ? 'Expand all sections' : 'Collapse all sections';
                          return (
                            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={label} title={label} data-collapse-all onClick={() => setCollapsed(allShut ? [] : project.sections.map((s) => s.name))}>
                              {allShut ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
                            </ActionIcon>
                          );
                        })()}
                      Description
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
          {project.sections.map((section, si) => searching && !shownParts(section).length ? null : (
            <Droppable key={si} droppableId={String(si)}>
              {(drop) => (
                <Table.Tbody ref={drop.innerRef} {...drop.droppableProps} data-section={si}>
                  <Table.Tr className="section">
                    <Table.Th colSpan={g.order.length + columns.length}>
                      <Group gap="sm" wrap="nowrap" className="section-head">
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          size="sm"
                          aria-label={`${collapsed.includes(section.name) ? 'Expand' : 'Collapse'} ${section.name}`}
                          aria-expanded={!collapsed.includes(section.name)}
                          data-collapse={si}
                          onClick={() => setCollapsed(collapsed.includes(section.name) ? collapsed.filter((n) => n !== section.name) : [...collapsed, section.name])}
                        >
                          {collapsed.includes(section.name) ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
                        </ActionIcon>
                        <EditCell
                          value={section.name}
                          inputClass="section-name"
                          aria-label="Section name"
                          onCommit={(text) => {
                            const name = text.trim();
                            if (!name) return;
                            if (collapsed.includes(section.name)) setCollapsed(collapsed.map((n) => (n === section.name ? name : n)));
                            return g.edit((p) => void (p.sections[si].name = name));
                          }}
                        />
                        <Text size="xs" c="dimmed" className="nowrap">
                          {searching ? `${shownParts(section).length} of ${plural(section.parts.length, 'part')}` : plural(section.parts.length, 'part')}
                        </Text>
                        <Group gap={0} wrap="nowrap">
                          {si > 0 && (
                            <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => moveSection(si, -1)} aria-label={`Move ${section.name} up`} title="Move section up">
                              <IconArrowUp size={14} />
                            </ActionIcon>
                          )}
                          {si < project.sections.length - 1 && (
                            <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => moveSection(si, 1)} aria-label={`Move ${section.name} down`} title="Move section down">
                              <IconArrowDown size={14} />
                            </ActionIcon>
                          )}
                        </Group>
                        {section.parts.length ? null : (
                          <Button size="compact-sm" variant="subtle" color="gray" onClick={() => g.edit((p) => void p.sections.splice(si, 1))}>
                            Remove section
                          </Button>
                        )}
                      </Group>
                    </Table.Th>
                  </Table.Tr>
                  {shownParts(section).map((part, pi) => (
                    <PartRow key={part.id} g={g} part={part} index={pi} locked={searching} />
                  ))}
                  {drop.placeholder}
                  {searching || collapsed.includes(section.name) ? null : <AddRow g={g} section={section} si={si} />}
                </Table.Tbody>
              )}
            </Droppable>
          ))}
        </DragDropContext>
      </Table>
      <OrdersDrawer g={g} opened={ordersOpen} onClose={() => setOrdersOpen(false)} />
      <Drawer
        opened={Boolean(editingPart) && phone}
        onClose={() => setEditing(null)}
        position="bottom"
        styles={{ content: { height: 'auto' } }}
        title={editingPart && <PriceTitle part={editingPart} shop={shops[editing.shop]} />}
      >
        {editingPart && <PriceForm g={g} part={editingPart} shop={editing.shop} />}
      </Drawer>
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
const HEAD_TEXT = { partNumber: 'Part Number', qty: 'Qty', best: 'Best', spent: 'Spent', expected: 'Expected By' };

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

const Legend = () => (
  <Group gap={6} ml="auto" visibleFrom="sm" className="legend">
    <span className="swatch chosen" />
    Best price
    <span className="swatch bought" />
    Ordered
  </Group>
);

function Warnings({ warnings }) {
  const [open, setOpen] = useState(false);
  if (!warnings.length) return null;
  return (
    <Alert color="orange" variant="light" p="xs" icon={<IconAlertTriangle size={18} />} className="warnings">
      <UnstyledButton onClick={() => setOpen(!open)} aria-expanded={open} fw={600} c="orange.9" fz="sm">
        {plural(warnings.length, 'warning')}
      </UnstyledButton>
      <Collapse expanded={open}>
        <List size="sm" mt={4} c="orange.9">
          {warnings.map((w) => (
            <List.Item key={w}>{w}</List.Item>
          ))}
        </List>
      </Collapse>
    </Alert>
  );
}

function ShopHead({ g, shop }) {
  const { shops, result, project } = g;
  const v = shops[shop];
  const removeShop = async () => {
    const priced = allParts(project).filter((p) => p.prices?.[shop]).length;
    if (!(await askConfirm('Remove shop', `Remove ${v.name} from this project${priced ? ` and its ${priced} price(s)` : ''}?`, 'Remove'))) return;
    g.edit((p) => {
      p.shops = p.shops.filter((x) => x !== shop);
      for (const part of allParts(p)) if (part.prices) delete part.prices[shop];
      if (p.shipping) delete p.shipping[shop];
    });
  };
  return (
    <Table.Th className="col-shop num" data-shop={shop} title={taxLabel(v, g.garage)}>
      {v.name}
      <Menu position="bottom-end" width={220} withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size="sm" className="shop-menu" aria-label={`${v.name} options`} title={`${v.name} options`}>
            <IconDots size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{taxLabel(v, g.garage)}</Menu.Label>
          {orderableParts(project, shop).length > 0 && <Menu.Item onClick={() => openOrderForm(g, shop)}>Record order…</Menu.Item>}
          {v.url && (
            <Menu.Item component="a" href={v.url} target="_blank" rel="noreferrer" rightSection={<IconExternalLink size={14} />}>
              Open website
            </Menu.Item>
          )}
          {(orderableParts(project, shop).length > 0 || v.url) && <Menu.Divider />}
          {project.orders?.some((o) => o.shop === shop) ? (
            <Menu.Item disabled leftSection={<IconLock size={14} />}>
              Has orders, so it stays
            </Menu.Item>
          ) : (
            <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={removeShop}>
              Remove from project
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </Table.Th>
  );
}

// A column with nothing left to buy: if it has orders, say so and show what they cost.
function AllOrdered({ g, shop }) {
  const orders = (g.project.orders ?? []).filter((o) => o.shop === shop);
  if (!orders.length) return null;
  const spent = round(orders.reduce((s, o) => s + (o.total ?? 0), 0));
  return (
    <UnstyledButton onClick={g.showOrders} title={`All ordered: ${plural(orders.length, 'order')} came to ${g.$(spent)}. Click to see them.`} aria-label={`All ordered at ${g.shops[shop].name}, ${g.$(spent)}`} data-foot-ordered={shop} fz="inherit" fw="inherit">
      <Group justify="flex-end" gap={4} wrap="nowrap" c="blue.7">
        <IconCircleCheck size={15} />
        <span className="tabular">{g.$(spent)}</span>
      </Group>
    </UnstyledButton>
  );
}

// What each column's total is made of. Duties only come from international shops.
const PIECES = [
  ['subtotal', 'Parts'],
  ['tax', 'Tax'],
  ['fees', 'Duties'],
  ['shipping', 'Shipping'],
];

// The same pieces for what was spent, from the orders placed.
function spentPieces(project) {
  const sum = { subtotal: 0, tax: 0, fees: 0, shipping: 0 };
  for (const o of project.orders ?? []) {
    for (const item of o.items) sum.subtotal += item.qty * item.price;
    for (const key of ['tax', 'fees', 'shipping']) sum[key] += o[key] ?? 0;
  }
  return sum;
}

// The totals line sits above the column headers, like the spreadsheet, and opens to show each
// column's parts, tax, duties and shipping.
function Totals({ g }) {
  const { columns, result } = g;
  const [open, setOpen] = useLocalStorage({ key: 'garage-totals-open', defaultValue: false });
  const best = Object.fromEntries(PIECES.map(([key]) => [key, round(Object.values(result.shops).reduce((s, t) => s + t[key], 0))]));
  const spent = spentPieces(g.project);
  const cell = (value, props = {}) => (
    <Table.Td className="num pad" {...props}>
      {value ? g.$(value) : ''}
    </Table.Td>
  );
  return (
    <>
      <Table.Tr className={open ? 'totals' : 'totals block-end'}>
        {rowCells(
          g,
          (key) =>
            key === 'name' ? (
              <Table.Th className="col-name label">
                <UnstyledButton onClick={() => setOpen(!open)} aria-expanded={open} data-action="toggle-totals" className="totals-toggle">
                  {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                  Totals
                </UnstyledButton>
              </Table.Th>
            ) : key === 'shops' ? (
              columns.map((v) => (
                <Table.Td key={v} className="num pad">
                  {result.shops[v] ? <span data-foot={v}>{g.$(result.shops[v].total)}</span> : <AllOrdered g={g} shop={v} />}
                </Table.Td>
              ))
            ) : key === 'best' ? (
              <Table.Td className="num pad all-total">
                <span data-foot="best">{g.$(result.remaining)}</span>
              </Table.Td>
            ) : key === 'spent' ? (
              <Table.Td className="num pad">
                <span data-foot="spent">{g.$(result.spent)}</span>
              </Table.Td>
            ) : null,
          { className: 'blank' },
        )}
      </Table.Tr>
      {open &&
        PIECES.map(([key, label], i) => (
          <Table.Tr key={key} className={i === PIECES.length - 1 ? 'breakdown block-end' : 'breakdown'} data-piece={key}>
            {rowCells(
              g,
              (col) =>
                col === 'name' ? (
                  <Table.Th className="col-name label">{label}</Table.Th>
                ) : col === 'shops' ? (
                  columns.map((v) => (key === 'shipping' ? <ShippingCell key={v} g={g} shop={v} /> : cell(result.shops[v]?.[key], { key: v, 'data-shop': v })))
                ) : col === 'best' ? (
                  cell(best[key])
                ) : col === 'spent' ? (
                  cell(round(spent[key]))
                ) : null,
              { className: 'blank' },
            )}
          </Table.Tr>
        ))}
    </>
  );
}

// The shipping you expect to pay this shop for this project's order, typed into the totals breakdown.
function ShippingCell({ g, shop }) {
  const value = g.project.shipping?.[shop];
  return (
    <Table.Td data-shop={shop}>
      <EditCell
        value={value == null ? '' : g.$(value)}
        inputClass="num"
        placeholder="add"
        aria-label={`Shipping from ${g.shops[shop].name}`}
        data-key={`shipping:${shop}`}
        onCommit={(typed) =>
          g.edit((p) => {
            const amount = parseMoney(typed);
            p.shipping ??= {};
            if (amount === undefined) delete p.shipping[shop];
            else p.shipping[shop] = amount;
            if (!Object.keys(p.shipping).length) delete p.shipping;
          })
        }
      />
    </Table.Td>
  );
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
      tooltip={key === 'name' ? (part.notes ?? '') : undefined}
      aria-label={`${label} of ${part.name}`}
      inputMode={key === 'qty' ? 'numeric' : undefined}
      data-col={key}
      data-key={`${part.id}:${key}`}
      onCommit={(typed) =>
        g.edit((p) => {
          const target = findPart(p, part.id);
          const raw = typed.trim();
          if (key === 'qty') {
            if (!/^\d+$/.test(raw)) throw new Error('Quantity must be a whole number. Use 0 to keep a part as an alternative.');
            target.qty = Number(raw);
          } else if (key === 'name' && !raw) throw new Error('A part needs a description.');
          else if (raw) target[key] = raw;
          else delete target[key];
        })
      }
    />
  );
  const remove = async () => {
    if (await askConfirm('Delete part', `Delete "${part.name}"?`, 'Delete')) g.edit((p) => p.sections.forEach((s) => (s.parts = s.parts.filter((x) => x.id !== part.id))));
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
                    <span {...drag.dragHandleProps} className="grip" aria-label={`Drag ${part.name} to move it`} title="Drag to move">
                      <IconGripVertical size={14} />
                    </span>
                    {field('name', 'Description')}
                  </Group>
                </Table.Td>
              );
            if (key === 'partNumber') return <Table.Td>{field('partNumber', 'Part number', 'mono')}</Table.Td>;
            if (key === 'qty') return <Table.Td>{field('qty', 'Quantity', 'num')}</Table.Td>;
            if (key === 'shops') return columns.map((v) => <PriceCell key={v} g={g} part={part} shop={v} />);
            if (key === 'best') return <BestCell g={g} part={part} />;
            if (key === 'spent') return <Table.Td className="num pad spent">{g.spent[part.id] != null ? g.$(g.spent[part.id]) : ''}</Table.Td>;
            if (key === 'expected')
              return (
                <Table.Td>
                  <DateCell
                    value={part.expected}
                    label={`expected by date of ${part.name}`}
                    data-col="expected"
                    data-key={`${part.id}:expected`}
                    onChange={(date) =>
                      g.edit((p) => {
                        const target = findPart(p, part.id);
                        if (date) target.expected = date;
                        else delete target.expected;
                      })
                    }
                  />
                </Table.Td>
              );
            if (key.startsWith('col:')) return <CustomCell g={g} part={part} column={g.custom.get(key.slice(4))} />;
            return (
              <Table.Td className="col-menu">
                {ordered.has(part.id) ? null : (
                  <ActionIcon variant="subtle" color="gray" aria-label={`Delete ${part.name}`} title={`Delete ${part.name}`} onClick={remove}>
                    <IconTrash size={16} />
                  </ActionIcon>
                )}
              </Table.Td>
            );
          })}
        </Table.Tr>
      )}
    </Draggable>
  );
}

const PriceTitle = ({ part, shop }) => (
  <div>
    <Text fw={600} size="sm">
      {part.name}
    </Text>
    <Text size="xs" c="dimmed">
      {shop.name}
    </Text>
  </div>
);

function PriceCell({ g, part, shop }) {
  const price = part.prices?.[shop];
  const intl = g.shops[shop].international === true;
  const extra = intl ? round((price?.duties ?? 0) + (price?.taxes ?? 0)) : 0;
  const locked = g.ordered.has(part.id);
  const open = !locked && g.editing?.part === part.id && g.editing.shop === shop;
  const cls = ['price', g.result.best[part.id]?.shop === shop && 'chosen', g.ordered.get(part.id)?.shop === shop && 'bought'].filter(Boolean).join(' ');
  return (
    <Table.Td className={cls}>
      <Popover opened={open && !g.phone} onChange={(o) => o || g.setEditing(null)} position="bottom-start" shadow="md" trapFocus returnFocus withinPortal>
        <Popover.Target>
          <UnstyledButton
            className="cell num"
            data-col={`v:${shop}`}
            data-key={`${part.id}:v:${shop}`}
            aria-label={`${g.shops[shop].name} price of ${part.name}`}
            title={[price?.pack && `${g.$(price.price)} for a set of ${price.pack}`, locked && 'Ordered, so the price is locked. Edit the order to change what you paid.'].filter(Boolean).join('. ') || undefined}
            aria-disabled={locked || undefined}
            data-locked={locked || undefined}
            onClick={() => locked || g.setEditing(open ? null : { part: part.id, shop })}
          >
            {price ? g.$(price.price) : ''}
            {extra ? <small className="extra">+{g.$(extra)}</small> : null}
            {price?.pack ? (
              <small className="extra" data-pack>
                /{price.pack}
              </small>
            ) : null}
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
        <Tag color="blue" component="button" onClick={g.showOrders} style={{ cursor: 'pointer' }} title={`Ordered ${day(order.date)}${order.order ? `, order ${order.order}` : ''}. See the order.`}>
          ordered
        </Tag>
      </Group>
    );
  else if (g.result.unpriced.includes(part.id)) content = <Tag color="orange">no price</Tag>;
  else if (best)
    content = (
      <Group justify="space-between" gap="sm" wrap="nowrap" preventGrowOverflow={false}>
        <Text span size="xs" c="dimmed">
          {g.shops[best.shop].name}
        </Text>
        <span className="tabular">{g.$(best.amount)}</span>
      </Group>
    );
  return <Table.Td className="best pad">{content}</Table.Td>;
}

function AddRow({ g, section, si }) {
  const blank = { name: '', partNumber: '', qty: '1' };
  const [v, setV] = useState(blank);
  const input = (key, props) => (
    <CellInput value={v[key]} onChange={(e) => setV({ ...v, [key]: e.currentTarget.value })} data-dirty={v[key] !== blank[key] || undefined} {...props} />
  );
  // Saves the new part on Enter, when focus leaves the row with a description typed, or when a
  // price spot is clicked. Gives the new part's id, or nothing if it wasn't added.
  const add = async () => {
    const name = v.name.trim();
    if (!name) return;
    const qty = /^\d+$/.test(v.qty.trim()) ? Number(v.qty.trim()) : 1;
    const id = newId(allParts(g.project).map((x) => x.id));
    setV(blank);
    const added = await g.edit((p) => {
      const part = { id: allParts(p).some((x) => x.id === id) ? newId(allParts(p).map((x) => x.id)) : id, name, qty, prices: {} };
      if (v.partNumber.trim()) part.partNumber = v.partNumber.trim();
      p.sections[si].parts.push(part);
    });
    if (!added) setV(v);
    return added ? id : undefined;
  };
  // A price spot adds the part from what is typed, then opens that shop's price editor for it.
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
          <Table.Td className="col-name">{input('name', { placeholder: '+ Add a part', 'aria-label': `New part description in ${section.name}` })}</Table.Td>
        ) : key === 'partNumber' ? (
          <Table.Td>{input('partNumber', { placeholder: 'Part number', 'aria-label': `New part number in ${section.name}`, inputClass: 'mono' })}</Table.Td>
        ) : key === 'qty' ? (
          <Table.Td>{input('qty', { inputMode: 'numeric', 'aria-label': `New part quantity in ${section.name}`, inputClass: 'num' })}</Table.Td>
        ) : key === 'shops' ? (
          g.columns.map((shop) => (
            <Table.Td key={shop} className="price">
              <UnstyledButton
                className="cell num add-price"
                aria-label={`Add this part with a ${g.shops[shop].name} price`}
                title={v.name.trim() ? `Add this part and enter its ${g.shops[shop].name} price` : 'Type a description first'}
                data-add-price={shop}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => addPrice(shop, e)}
              >
                + price
              </UnstyledButton>
            </Table.Td>
          ))
        ) : null,
      )}
    </Table.Tr>
  );
}
