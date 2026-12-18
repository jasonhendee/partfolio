// The project on a phone: one line per part with its best price, and a sheet that edits a part and
// its price at every shop. The grid needs a wide screen; this shows the same plan.
import { Draggable, Droppable } from '@hello-pangea/dnd';
import { Box, ActionIcon, Anchor, Badge, Button, Checkbox, Group, Menu, NativeSelect, ScrollArea, Stack, Text, TextInput, Textarea, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconChevronDown, IconChevronRight, IconDotsVertical, IconPencil, IconPlus, IconReceipt, IconTrash, IconGripVertical, IconTag, IconPin } from '@tabler/icons-react';
import { useState } from 'react';
import { PART, allParts, delivery, expectedBy, isWebUrl, kindOf, webUrl } from '../../lib/partfolio.mjs';
import { DateField } from './Columns.jsx';
import { openOrderForm } from './Orders.jsx';
import { PriceForm } from './PriceForm.jsx';
import { DELIVERY, KindTag, pinCost, pinnedHere, SectionBar, SectionTotal, ShopBar, ShopMenu, StaleMark, addPart, deliveryTitle, priceCharges, setExpected, shopTotal, useShopDrag } from './ProjectPage.jsx';
import { day, taxLabel, today } from './format.js';
import { Dialog } from './Dialog.jsx';
import { askConfirm, askForm, useStuckOnPage } from './ui.jsx';

const findPart = (project, id) => allParts(project).find((x) => x.id === id);

// Each shop's total. Tapping one opens that shop's options, including its shipping.
export function ShopTotals({ g }) {
  if (!g.columns.length) return null;
  return (
    <ScrollArea type="never" className="shop-totals">
      <Group gap={6} wrap="nowrap">
        {g.columns.map((shop) => (
          <ShopMenu key={shop} g={g} shop={shop}>
            <UnstyledButton className="shop-total" data-shop-total={shop} aria-label={`${g.shops[shop].name} options`}>
              <Text size="xs" c="dimmed" truncate>
                {g.shops[shop].name}
              </Text>
              <ShopAmount g={g} shop={shop} />
            </UnstyledButton>
          </ShopMenu>
        ))}
      </Group>
    </ScrollArea>
  );
}

// What a shop comes to, then the bar of what its orders cost and what is left to buy there.
function ShopAmount({ g, shop }) {
  const t = shopTotal(g, shop);
  if (!t.toBuy && !t.ordered)
    return (
      <Text size="sm" c="dimmed">
        nothing yet
      </Text>
    );
  return (
    <>
      <Text size="sm" fw={650} className="tabular" data-foot={t.toBuy ? shop : undefined} data-foot-ordered={t.toBuy ? undefined : shop}>
        {g.$(t.total)}
      </Text>
      <ShopBar g={g} t={t} shop={shop} />
    </>
  );
}

// The sections and their parts, one line each.
export function PhoneParts({ g, shownParts, matching, searching, collapsed, toggle, rename, moveSection }) {
  const { project } = g;
  const add = async (si) => {
    const values = await askForm({
      icon: IconTag,
      title: `Add ${g.term.a} to ${project.sections[si].name}`,
      submit: 'Add',
      fields: [
        { name: 'name', label: 'Name', required: true },
        { name: 'partNumber', label: 'Part number' },
        { name: 'qty', label: 'Qty', value: '1', type: 'text' },
      ],
    });
    if (!values?.name.trim()) return;
    const id = await addPart(g, si, values);
    if (id) g.setEditing({ part: id });
  };
  const stuck = useStuckOnPage();
  return (
    <div className="phone-parts" ref={stuck}>
      {project.sections.map((section, si) => {
        const parts = shownParts(section);
        const all = matching(section);
        if (searching && !all.length) return null;
        const shut = collapsed.includes(section.name);
        return (
          <section key={si} data-section={si}>
            <Group className="phone-section" gap={4} wrap="nowrap" data-sticky>
              <UnstyledButton onClick={() => toggle(section.name)} aria-expanded={!shut} data-collapse={si} className="phone-section-name">
                {shut ? <IconChevronRight size={16} /> : <IconChevronDown size={16} />}
                <Text fw={700} size="sm" truncate>
                  {section.name}
                </Text>
                <Text size="xs" c="dimmed" className="nowrap">
                  {searching ? `${all.length} of ${g.term.count(section.parts.length)}` : g.term.count(section.parts.length)}
                  <SectionTotal g={g} total={g.result.sections[si]} of={all.length < section.parts.length ? section.parts.length : 0} />
                </Text>
              </UnstyledButton>
              <SectionBar g={g} total={g.result.sections[si]} />
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" aria-label={`${section.name} options`}>
                    <IconDotsVertical size={16} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => rename(si)} rightSection={<IconPencil size={14} />}>
                    Rename
                  </Menu.Item>
                  {si > 0 && (
                    <Menu.Item onClick={() => moveSection(si, -1)} rightSection={<IconArrowUp size={14} />}>
                      Move up
                    </Menu.Item>
                  )}
                  {si < project.sections.length - 1 && (
                    <Menu.Item onClick={() => moveSection(si, 1)} rightSection={<IconArrowDown size={14} />}>
                      Move down
                    </Menu.Item>
                  )}
                  {section.parts.length ? null : (
                    <Menu.Item color="red" rightSection={<IconTrash size={14} />} onClick={() => g.edit((p) => void p.sections.splice(si, 1))}>
                      Remove {g.section.word}
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            </Group>
            <Droppable droppableId={String(si)}>
              {(drop) => (
                <div ref={drop.innerRef} {...drop.droppableProps}>
                  {parts.map((part, index) => (
                    <PartLine key={part.id} g={g} part={part} index={index} locked={searching} />
                  ))}
                  {drop.placeholder}
                </div>
              )}
            </Droppable>
            {searching || shut ? null : (
              <UnstyledButton className="phone-part phone-add" onClick={() => add(si)} data-phone-add={si}>
                <IconPlus size={16} /> {g.term.one}
              </UnstyledButton>
            )}
          </section>
        );
      })}
    </div>
  );
}

// What a part comes to: its best price and shop, or why it has none.
function Outcome({ g, part, long }) {
  const best = g.result.best[part.id];
  const order = g.ordered.get(part.id);
  if (order)
    // Like the grid's ordered tag, it opens the order; from the sheet, the sheet closes first.
    return (
      <Badge
        size="sm"
        variant="light"
        color={DELIVERY[delivery(part, g.ordered, today()).state]}
        tt="none"
        component="button"
        className="phone-ordered"
        title={deliveryTitle(part, g)}
        data-ordered-badge={part.id}
        onClick={() => {
          g.setEditing(null);
          openOrderForm(g, order.shop, order);
        }}
      >
        {(({ state }) => `${state === 'received' ? '✓ received from' : `${state} at`} ${g.shops[order.shop]?.name ?? order.shop}`)(delivery(part, g.ordered, today()))}
      </Badge>
    );
  if (part.qty === 0) return <Text size="sm" c="dimmed">not buying</Text>;
  if (g.result.unpriced.includes(part.id))
    return (
      <Badge size="sm" variant="light" color="warn" tt="none">
        no price
      </Badge>
    );
  if (!best) return null;
  return long ? (
    <Text size="sm">
      {best.pinned ? 'Pinned to' : 'Best at'} {g.shops[best.shop].name}, <b className="tabular">{g.$(best.amount)}</b>
      {part.qty > 1 ? ` for ${part.qty}` : ''}
      {best.cheapest ? (
        <Text span size="xs" c="dimmed" display="block" data-pin-cost>
          {pinCost(g, best)}
        </Text>
      ) : null}
    </Text>
  ) : (
    <div className="phone-best">
      <Text size="sm" c="var(--best-text)" className="tabular">
        {g.$(best.amount)}
      </Text>
      <Text size="xs" c="dimmed" truncate>
        {best.pinned ? <IconPin size={11} style={{ verticalAlign: -1, marginRight: 2 }} /> : null}
        {g.shops[best.shop].name}
      </Text>
    </div>
  );
}

// One part: hold its grip and drag to move it, as on a wide screen; tap the rest to open it.
function PartLine({ g, part, index, locked }) {
  const ordered = g.ordered.has(part.id);
  const cls = ['phone-part', part.qty === 0 && 'zero', g.ordered.has(part.id) && 'is-ordered'].filter(Boolean).join(' ');
  return (
    <Draggable draggableId={part.id} index={index} isDragDisabled={locked}>
      {(drag, snap) => (
        <div ref={drag.innerRef} {...drag.draggableProps} className={snap.isDragging ? 'phone-line dragging' : 'phone-line'}>
          <span {...drag.dragHandleProps} className="phone-grip" data-off={locked || undefined} aria-label={`Drag ${part.name} to move it`} data-grip={part.id}>
            <IconGripVertical size={16} />
          </span>
          <UnstyledButton className={cls} onClick={() => g.setEditing({ part: part.id })} data-part={part.id}>
            <Text size="sm" className="phone-part-name">
              {part.name}
              {part.qty > 1 ? <span className="phone-qty"> ×{part.qty}</span> : null} <KindTag g={g} part={part} />
            </Text>
            {ordered ? null : <Outcome g={g} part={part} />}
          </UnstyledButton>
          {/* An ordered part's tag is its own button, so it sits beside the row's, not inside it. */}
          {ordered ? <Outcome g={g} part={part} /> : null}
        </div>
      )}
    </Draggable>
  );
}

// The sheet for one part: every shop's price, then its details. A price opens its own form in the
// same sheet, and saving it comes back here.
export function PartSheet({ g, part, shop }) {
  const back = () => g.setEditing({ part: part.id });
  return (
    // A part and its prices show the same tag as the price popup on a wide screen. A price has a way back to the part on
    // the right, where a phone's sheet has no close button.
    <Dialog
      icon={IconTag}
      opened={Boolean(part)}
      onClose={() => g.setEditing(null)}
      styles={{ title: { flex: 1 } }}
      title={
        part && (
          <>
            <Box flex={1}>
              <Text fw={650}>{part.name}</Text>
              <Text size="xs" c="dimmed" fw={400}>
                {shop ? g.shops[shop].name : [part.partNumber, part.qty === 1 ? null : `Qty ${part.qty}`].filter(Boolean).join(' · ')}
              </Text>
            </Box>
            {shop && (
              <ActionIcon variant="subtle" color="gray" size="lg" onClick={back} aria-label="Back to the part" data-back>
                <IconArrowLeft size={20} />
              </ActionIcon>
            )}
          </>
        )
      }
      data-part-sheet
    >
      {part && (shop ? <PriceForm g={{ ...g, setEditing: back }} close={() => g.setEditing(null)} part={part} shop={shop} /> : <PartDetails key={part.id} g={g} part={part} />)}
    </Dialog>
  );
}

function PartDetails({ g, part }) {
  const ordered = g.ordered.get(part.id);
  // Every shop column, and the shop it was bought from even if that column is gone.
  const shops = ordered ? [...new Set([...g.columns, ordered.shop])].filter((shop) => g.shops[shop]) : g.columns;
  const remove = async () => {
    if (!(await askConfirm(`Delete ${g.term.word}`, `Delete "${part.name}"?`, 'Delete'))) return;
    g.setEditing(null);
    g.edit((p) => p.sections.forEach((s) => (s.parts = s.parts.filter((x) => x.id !== part.id))));
  };
  // As in a wide screen's row menu, a part still to buy can be ordered at its cheapest shop.
  const best = ordered ? undefined : g.result.best[part.id]?.shop;
  return (
    <Stack gap="md">
      <Outcome g={g} part={part} long />
      {best ? (
        <Button
          variant="light"
          leftSection={<IconReceipt size={16} />}
          onClick={() => {
            g.setEditing(null);
            openOrderForm(g, best, null, part);
          }}
          data-sheet-order={part.id}
        >
          Record order at {g.shops[best].name}
        </Button>
      ) : null}
      <div>
        {shops.map((shop) => (
          <ShopPrice key={shop} g={g} part={part} shop={shop} movable={!ordered && g.columns.length > 1} />
        ))}
        {g.columns.length ? null : (
          <Text size="sm" c="dimmed">
            Add a shop to enter prices.
          </Text>
        )}
        {ordered ? (
          <Text size="xs" c="dimmed" mt="xs" data-prices-locked>
            Tap what you paid to open the order.
          </Text>
        ) : null}
      </div>
      <DetailsForm g={g} part={part} />
      {g.spent[part.id] != null && (
        <Text size="sm" c="dimmed">
          Spent {g.$(g.spent[part.id])}
          {ordered ? `, ordered ${day(ordered.date)}` : ''}.
        </Text>
      )}
      {ordered ? null : (
        <Button variant="subtle" color="red" onClick={remove} data-delete-part>
          Delete {g.term.word}
        </Button>
      )}
    </Stack>
  );
}

function ShopPrice({ g, part, shop, movable }) {
  const drag = useShopDrag(g, shop, '[data-shop-row]', 'y');
  const price = part.prices?.[shop];
  const v = g.shops[shop];
  const { extra, estimated } = priceCharges(g, part, shop);
  const order = g.ordered.get(part.id);
  // Where it was bought, show what was paid for each listing and open the order.
  const bought = order?.shop === shop;
  const paid = bought ? order.items.find((item) => item.part === part.id)?.price : undefined;
  const state = bought ? (delivery(part, g.ordered, today())?.state === 'received' ? 'bought received' : 'bought') : g.result.best[part.id]?.shop === shop ? 'chosen' : '';
  return (
    <Group justify="space-between" wrap="nowrap" className="phone-price-row" data-shop-row data-shop={shop}>
      {movable ? (
        <span className="phone-grip shop-grip" onPointerDown={drag} aria-label={`Drag ${v.name} to move it`} data-shop-grip={shop}>
          <IconGripVertical size={16} />
        </span>
      ) : null}
      <div className="phone-price-shop">
        <Text size="sm">{v.name}</Text>
        <Text size="xs" c="dimmed">
          {taxLabel(v, g.settings)}
          {price?.url ? (
            <>
              {' · '}
              <Anchor href={price.url} target="_blank" rel="noreferrer" inherit>
                listing
              </Anchor>
            </>
          ) : null}
        </Text>
      </div>
      <UnstyledButton
        className={`phone-price ${state}`}
        onClick={() => {
          if (!bought) return g.setEditing({ part: part.id, shop });
          g.setEditing(null);
          openOrderForm(g, order.shop, order);
        }}
        data-opens-order={bought || undefined}
        aria-label={`${v.name} price of ${part.name}`}
        data-phone-price={shop}
      >
        {paid != null ? g.$(paid) : price ? g.$(price.price) : 'add'}
        {extra ? (
          <small className="extra" data-charges={estimated ? 'estimated' : 'entered'}>
            {' '}+{g.$(extra)}
            {estimated ? ' est.' : ''}
          </small>
        ) : null}
        {price?.pack ? <small className="extra"> /{price.pack}</small> : null}
        {pinnedHere(g, part, shop) ? <IconPin size={12} className="pin" data-pinned /> : null}
        <StaleMark g={g} shop={shop} seen={price?.seen} locked={Boolean(order)} />
      </UnstyledButton>
    </Group>
  );
}

// What the grid's other columns hold, saved together.
function DetailsForm({ g, part }) {
  const custom = g.project.columns ?? [];
  // The kinds this project's shops sell, and the row's own even if none sells it now.
  const kinds = g.kinds.some((k) => k.id === kindOf(part)) ? g.kinds : [...g.kinds, { id: kindOf(part), name: g.kindName(kindOf(part)) }];
  const initial = {
    name: part.name,
    kind: kindOf(part),
    partNumber: part.partNumber ?? '',
    qty: String(part.qty),
    expected: expectedBy(part, g.ordered) ?? '',
    notes: part.notes ?? '',
    ...Object.fromEntries(custom.map((c) => [`col:${c.id}`, part.fields?.[c.id] ?? (c.type === 'check' ? false : '')])),
  };
  const [v, setV] = useState(initial);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const set = (key) => (e) => setV({ ...v, [key]: e.currentTarget.type === 'checkbox' ? e.currentTarget.checked : e.currentTarget.value });
  const text = (key, label, props) => <TextInput label={label} value={v[key]} onChange={set(key)} {...props} />;

  const order = g.ordered.get(part.id);
  // Only a part on its way has an Expected date, and it lives on its line in the order.
  const coming = order && delivery(part, g.ordered, today()).state !== 'received';
  const save = async (e) => {
    e.preventDefault();
    if (coming && v.expected !== initial.expected) await setExpected(g, part.id, v.expected);
    g.edit((p) => {
      const target = findPart(p, part.id);
      const name = v.name.trim();
      if (!name) throw new Error(`${g.term.A} needs a name.`);
      if (!/^\d+$/.test(v.qty.trim())) throw new Error(`Quantity must be a whole number. Use 0 to keep ${g.term.a} as an alternative.`);
      target.name = name;
      target.qty = Number(v.qty.trim());
      if (v.kind === PART.id) delete target.kind;
      else target.kind = v.kind;
      for (const key of ['partNumber', 'notes']) {
        const raw = v[key].trim();
        if (raw) target[key] = raw;
        else delete target[key];
      }
      const fields = {};
      for (const c of custom) {
        const raw = v[`col:${c.id}`];
        if (c.type === 'check') {
          if (raw) fields[c.id] = true;
          continue;
        }
        const t = String(raw).trim();
        if (!t) continue;
        if (c.type === 'link') {
          const url = webUrl(t);
          if (!isWebUrl(url)) throw new Error(`${c.name} takes a web address, starting with https://`);
          fields[c.id] = url;
        } else if (c.type === 'number') {
          const n = Number(t.replace(/,/g, ''));
          if (!Number.isFinite(n)) throw new Error(`${c.name} takes a number.`);
          fields[c.id] = n;
        } else fields[c.id] = t;
      }
      if (Object.keys(fields).length) target.fields = fields;
      else delete target.fields;
    });
  };

  return (
    <form onSubmit={save} data-part-details>
      <Stack gap="xs">
        {text('name', 'Name', { required: true })}
        {kinds.length > 1 ? <NativeSelect label="Kind" name="kind" data={kinds.map((k) => ({ value: k.id, label: k.name }))} value={v.kind} onChange={set('kind')} data-kind-select /> : null}
        <Group gap="xs" grow>
          {text('partNumber', 'Part number')}
          {text('qty', 'Qty', { inputMode: 'numeric', maw: 90 })}
        </Group>
        {coming ? <DateField label="Expected by" value={v.expected} onChange={(d) => setV({ ...v, expected: d })} data-date="expected" /> : null}
        {custom.map((c) =>
          c.type === 'check' ? (
            <Checkbox key={c.id} label={c.name} checked={v[`col:${c.id}`] === true} onChange={set(`col:${c.id}`)} />
          ) : c.type === 'date' ? (
            <DateField key={c.id} label={c.name} value={v[`col:${c.id}`]} onChange={(d) => setV({ ...v, [`col:${c.id}`]: d })} />
          ) : (
            <TextInput
              key={c.id}
              label={c.name}
              value={v[`col:${c.id}`]}
              onChange={set(`col:${c.id}`)}
              type={c.type === 'link' ? 'url' : 'text'}
              inputMode={c.type === 'number' ? 'decimal' : undefined}
            />
          ),
        )}
        <Textarea label="Notes" value={v.notes} onChange={set('notes')} autosize minRows={2} />
        <Button type="submit" disabled={!dirty} data-submit>
          Save
        </Button>
      </Stack>
    </form>
  );
}
