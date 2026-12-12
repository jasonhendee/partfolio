// A project's own fields (`columns` in the file): the editor that adds, places and removes them, and
// the grid cells that show and edit their values.
import { ActionIcon, Button, Checkbox, Group, List, NativeSelect, Paper, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { modals } from '@mantine/modals';
import { IconExternalLink, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { BUILT_IN_COLUMNS, COLUMN_TYPES, allParts, columnOrder, fieldFits, isWebUrl, newId, slug, webUrl } from '../../lib/partfolio.mjs';
import { sectionTermOf, termOf } from './format.js';
import { EditCell, isPhone, notify, usePhone } from './ui.jsx';

const findPart = (project, id) => allParts(project).find((x) => x.id === id);

// Sets or clears one custom value on a part.
const setField = (g, part, id, value) =>
  g.edit((p) => {
    const target = findPart(p, part.id);
    target.fields ??= {};
    if (value === undefined) delete target.fields[id];
    else target.fields[id] = value;
    if (!Object.keys(target.fields).length) delete target.fields;
  });

// A date cell with a calendar, used by Expected By and by date columns.
export function DateCell({ value, label, onChange, ...props }) {
  return (
    <DatePickerInput
      variant="unstyled"
      classNames={{ input: 'cell date' }}
      value={value ?? null}
      valueFormat="MMM D, YYYY"
      clearable
      clearButtonProps={{ 'aria-label': `Clear ${label}` }}
      placeholder=""
      popoverProps={{ withinPortal: true }}
      aria-label={label}
      onChange={(date) => onChange(date || undefined)}
      {...props}
    />
  );
}

// A date in a form, with the same calendar as the grid's date cells. Values are YYYY-MM-DD, or '' when empty.
export function DateField({ value, onChange, ...props }) {
  return <DatePickerInput value={value || null} valueFormat="MMM D, YYYY" clearable popoverProps={{ withinPortal: true }} onChange={(date) => onChange(date || '')} {...props} />;
}

// One part's value in a custom column, edited the way its type suggests.
export function CustomCell({ g, part, column }) {
  const value = part.fields?.[column.id];
  const label = `${column.name} of ${part.name}`;
  const tags = { 'data-col': `col:${column.id}`, 'data-key': `${part.id}:col:${column.id}` };
  const save = (v) => setField(g, part, column.id, v);
  if (column.type === 'check')
    return (
      <Table.Td className="col-custom check">
        <Checkbox checked={value === true} onChange={(e) => save(e.currentTarget.checked || undefined)} aria-label={label} size="xs" {...tags} />
      </Table.Td>
    );
  if (column.type === 'date')
    return (
      <Table.Td className="col-custom">
        <DateCell value={value} label={label} onChange={save} {...tags} />
      </Table.Td>
    );
  const number = column.type === 'number';
  return (
    <Table.Td className={column.type === 'link' ? 'col-custom linked' : 'col-custom'}>
      <EditCell
        value={value ?? ''}
        inputClass={number ? 'num' : ''}
        inputMode={number ? 'decimal' : undefined}
        aria-label={label}
        {...tags}
        onCommit={(typed) => {
          const raw = typed.trim();
          if (!raw) return save(undefined);
          if (column.type === 'link') {
            const url = webUrl(raw);
            if (!isWebUrl(url)) throw new Error(`${column.name} takes a web address, starting with https://`);
            return save(url);
          }
          if (!number) return save(raw);
          const n = Number(raw.replace(/,/g, ''));
          if (!Number.isFinite(n)) throw new Error(`${column.name} takes a number.`);
          return save(n);
        }}
      />
      {column.type === 'link' && value ? (
        <a className="link" href={value} target="_blank" rel="noreferrer" title="Open link" aria-label={`Open ${label}`}>
          <IconExternalLink size={12} />
        </a>
      ) : null}
    </Table.Td>
  );
}

let seq = 0;
export function openColumnsForm(g) {
  const modalId = `columns-${++seq}`;
  modals.open({ modalId, size: 'lg', fullScreen: isPhone(), title: 'Fields', children: <ColumnsForm g={g} close={() => modals.close(modalId)} /> });
}

const BUILT_IN_NAMES = { ...BUILT_IN_COLUMNS, shops: 'Shop prices' };

// The grid's order with these fields placed, each right after the one it names. Fields placed after
// the same one keep the order they are listed in. A loop can't be placed, so it goes last.
function arrange(rows) {
  const order = Object.keys(BUILT_IN_COLUMNS);
  let pending = rows;
  while (pending.length) {
    const ready = pending.filter((r) => order.includes(r.after));
    if (!ready.length) {
      order.push(...pending.map((r) => `col:${r.key}`));
      break;
    }
    for (const r of [...ready].reverse()) order.splice(order.indexOf(r.after) + 1, 0, `col:${r.key}`);
    pending = pending.filter((r) => !ready.includes(r));
  }
  return order;
}

// Whether placing a field after `anchor` would make a loop, because `anchor` already follows it.
function follows(rows, anchor, key) {
  for (let at = anchor; at?.startsWith('col:'); at = rows.find((r) => `col:${r.key}` === at)?.after) if (at === `col:${key}`) return true;
  return false;
}

let newRow = 0;

function ColumnsForm({ g, close }) {
  const { project } = g;
  const phone = usePhone();
  const [rows, setRows] = useState(() => {
    const order = columnOrder(project);
    return (project.columns ?? []).map((c) => ({ ...c, key: c.id, after: order[order.indexOf(`col:${c.id}`) - 1] }));
  });
  const [term, setTerm] = useState(project.term ?? '');
  const [sectionTerm, setSectionTerm] = useState(project.sectionTerm ?? '');
  const set = (i, change) => setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const remove = (i) => setRows(rows.filter((_, j) => j !== i).map((r) => (r.after === `col:${rows[i].key}` ? { ...r, after: rows[i].after } : r)));
  const order = arrange(rows);
  const nameOf = (key) => (key.startsWith('col:') ? rows.find((r) => `col:${r.key}` === key)?.name.trim() || 'New field' : BUILT_IN_NAMES[key]);
  const parts = allParts(project);
  // What saving would clear: values in removed fields, and values that no longer fit a changed type.
  const lost = (project.columns ?? []).flatMap((c) => {
    const row = rows.find((r) => r.id === c.id);
    const n = parts.filter((p) => p.fields?.[c.id] !== undefined && (!row || !fieldFits(row.type, p.fields[c.id]))).length;
    return n ? [`${row ? `Changing ${c.name} to ${COLUMN_TYPES[row.type]}` : `Removing ${c.name}`} clears ${n === 1 ? '1 value' : `${n} values`}.`] : [];
  });

  const save = async (e) => {
    e.preventDefault();
    if (rows.some((r) => !r.name.trim())) return notify('Every field needs a name.');
    const ok = await g.edit((p) => {
      const taken = [];
      const columns = rows.map((r) => {
        let id = r.id;
        if (!id) {
          const base = slug(r.name) || 'field';
          id = [...(p.columns ?? []).map((c) => c.id), ...taken].includes(base) ? newId(taken) : base;
        }
        taken.push(id);
        return { id, name: r.name.trim(), type: r.type, at: order.indexOf(`col:${r.key}`) };
      });
      const byId = new Map(columns.map((c) => [c.id, c]));
      for (const part of allParts(p)) {
        if (!part.fields) continue;
        for (const [id, value] of Object.entries(part.fields)) if (!byId.has(id) || !fieldFits(byId.get(id).type, value)) delete part.fields[id];
        if (!Object.keys(part.fields).length) delete part.fields;
      }
      if (columns.length) p.columns = columns;
      else delete p.columns;
      // A word the same as the settings' is left out, so the project follows the settings if they change.
      for (const [key, typed, fallback] of [['term', term, termOf(null, g.settings).one], ['sectionTerm', sectionTerm, sectionTermOf(null, g.settings).one]]) {
        const word = typed.trim();
        if (word && word !== fallback) p[key] = word;
        else delete p[key];
      }
    });
    if (ok) close();
  };

  const types = Object.entries(COLUMN_TYPES).map(([value, label]) => ({ value, label }));
  return (
    <form onSubmit={save} data-columns-form>
      <Stack gap="sm">
        <Group gap="xs" rowGap="sm" wrap={phone ? 'wrap' : 'nowrap'} data-terms>
          <Group gap="xs" wrap="nowrap" w={phone ? '100%' : undefined}>
            <Text fw={600} size="sm" className="nowrap">
              Each row is {termOf({ term }, g.settings).a.split(' ')[0]}
            </Text>
            <TextInput aria-label="What each row is" placeholder={termOf(null, g.settings).one} value={term} onChange={(e) => setTerm(e.currentTarget.value)} maxLength={30} w={150} name="term" data-term />
          </Group>
          <Group gap="xs" wrap="nowrap" w={phone ? '100%' : undefined}>
            <Text fw={600} size="sm" className="nowrap">
              grouped by
            </Text>
            <TextInput aria-label="What groups the rows" placeholder={sectionTermOf(null, g.settings).one} value={sectionTerm} onChange={(e) => setSectionTerm(e.currentTarget.value)} maxLength={30} w={150} name="sectionTerm" data-section-term />
          </Group>
        </Group>
        <Text size="sm" c="dimmed">
          Track more about each {termOf({ term }, g.settings).word}, such as a code from a catalog or whether it's installed.
        </Text>
        {rows.map((r, i) => {
          // On a phone each field is a card with its name on a line of its own; labels repeat so each card reads alone.
          const label = (text) => (phone || !i ? text : undefined);
          const anchors = order.filter((key) => key !== `col:${r.key}` && !follows(rows, key, r.key)).map((key) => ({ value: key, label: nameOf(key) }));
          const name = <TextInput label={label('Name')} aria-label="Field name" value={r.name} onChange={(e) => set(i, { name: e.currentTarget.value })} flex={1} data-autofocus={!r.id || undefined} />;
          const rest = (
            <>
              <Select label={label('Type')} aria-label="Field type" data={types} value={r.type} onChange={(type) => type && set(i, { type })} allowDeselect={false} w={phone ? undefined : 120} flex={phone ? 1 : undefined} />
              <NativeSelect label={label('Show after')} aria-label="Show after" data={anchors} value={r.after} onChange={(e) => set(i, { after: e.currentTarget.value })} w={phone ? undefined : 160} flex={phone ? 1 : undefined} />
              <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove ${r.name || 'field'}`} onClick={() => remove(i)}>
                <IconTrash size={16} />
              </ActionIcon>
            </>
          );
          return phone ? (
            <Paper key={r.key} withBorder radius="md" p="sm" data-column-row={i}>
              <Stack gap="xs">
                {name}
                <Group gap="xs" wrap="nowrap" align="flex-end">
                  {rest}
                </Group>
              </Stack>
            </Paper>
          ) : (
            <Group key={r.key} gap="xs" wrap="nowrap" align="flex-end" data-column-row={i}>
              {name}
              {rest}
            </Group>
          );
        })}
        <Group>
          <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setRows([...rows, { id: null, key: `new-${++newRow}`, name: '', type: 'text', after: 'qty' }])} data-add-column>
            Field
          </Button>
        </Group>
        <div data-column-preview>
          <Text size="xs" c="dimmed">
            {phone ? 'On a wider screen, the grid shows:' : 'The grid shows:'}
          </Text>
          <List size="xs" c="dimmed" spacing={2} withPadding>
            {order.map((key) => (
              <List.Item key={key}>{nameOf(key)}</List.Item>
            ))}
          </List>
        </div>
        {lost.map((line) => (
          <Text key={line} size="sm" c="orange.8" data-column-loss>
            {line}
          </Text>
        ))}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={close} flex={phone ? 1 : undefined}>
            Cancel
          </Button>
          <Button type="submit" data-submit flex={phone ? 1 : undefined}>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
