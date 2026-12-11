// A project's own columns: the editor that adds, places and removes them, and the cells that show
// and edit their values in the grid.
import { ActionIcon, Button, Checkbox, Group, NumberInput, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { modals } from '@mantine/modals';
import { IconExternalLink, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { BUILT_IN_COLUMNS, COLUMN_TYPES, allParts, columnOrder, fieldFits, isWebUrl, newId, slug, webUrl } from '../../lib/partfolio.mjs';
import { EditCell, notify } from './ui.jsx';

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
  modals.open({ modalId, size: 'lg', title: 'Columns', children: <ColumnsForm g={g} close={() => modals.close(modalId)} /> });
}

// The table's columns numbered from 0, with these custom columns placed, for the editor's preview.
const preview = (rows) =>
  columnOrder({ columns: rows.map((r, i) => ({ ...r, id: `row-${i}`, at: Number(r.at) || 1 })) }).map((key) =>
    key.startsWith('col:') ? rows[Number(key.slice(8))].name.trim() || 'New column' : BUILT_IN_COLUMNS[key],
  );

function ColumnsForm({ g, close }) {
  const { project } = g;
  const [rows, setRows] = useState(() => (project.columns ?? []).map((c) => ({ ...c })));
  const set = (i, change) => setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const order = preview(rows);
  const parts = allParts(project);
  // What saving would clear: values in removed columns, and values that no longer fit a changed type.
  const lost = (project.columns ?? []).flatMap((c) => {
    const row = rows.find((r) => r.id === c.id);
    const n = parts.filter((p) => p.fields?.[c.id] !== undefined && (!row || !fieldFits(row.type, p.fields[c.id]))).length;
    return n ? [`${row ? `Changing ${c.name} to ${COLUMN_TYPES[row.type]}` : `Removing ${c.name}`} clears ${n === 1 ? '1 value' : `${n} values`}.`] : [];
  });

  const save = async (e) => {
    e.preventDefault();
    if (rows.some((r) => !r.name.trim())) return notify('Every column needs a name.');
    if (rows.some((r) => !Number.isInteger(Number(r.at)) || Number(r.at) < 1)) return notify('Positions start at 1. Description is always 0.');
    const ok = await g.edit((p) => {
      const taken = [];
      const columns = rows.map((r) => {
        let id = r.id;
        if (!id) {
          const base = slug(r.name) || 'column';
          id = [...(p.columns ?? []).map((c) => c.id), ...taken].includes(base) ? newId(taken) : base;
        }
        taken.push(id);
        return { id, name: r.name.trim(), type: r.type, at: Number(r.at) };
      });
      const byId = new Map(columns.map((c) => [c.id, c]));
      for (const part of allParts(p)) {
        if (!part.fields) continue;
        for (const [id, value] of Object.entries(part.fields)) if (!byId.has(id) || !fieldFits(byId.get(id).type, value)) delete part.fields[id];
        if (!Object.keys(part.fields).length) delete part.fields;
      }
      if (columns.length) p.columns = columns;
      else delete p.columns;
    });
    if (ok) close();
  };

  const types = Object.entries(COLUMN_TYPES).map(([value, label]) => ({ value, label }));
  return (
    <form onSubmit={save} data-columns-form>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Add columns this project needs. Position is the column's place in the table, counting from 0. The shop columns count as one place.
        </Text>
        {rows.map((r, i) => (
          <Group key={r.id ?? `new-${i}`} gap="xs" wrap="nowrap" align="flex-end" data-column-row={i}>
            <TextInput label={i ? undefined : 'Name'} aria-label="Column name" value={r.name} onChange={(e) => set(i, { name: e.currentTarget.value })} flex={1} data-autofocus={!r.id || undefined} />
            <Select label={i ? undefined : 'Type'} aria-label="Column type" data={types} value={r.type} onChange={(type) => type && set(i, { type })} allowDeselect={false} w={120} />
            <NumberInput label={i ? undefined : 'Position'} aria-label="Column position" value={r.at} onChange={(at) => set(i, { at })} min={1} allowDecimal={false} w={90} />
            <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove ${r.name || 'column'}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}
        <Group>
          <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setRows([...rows, { id: null, name: '', type: 'text', at: 3 }])} data-add-column>
            Add column
          </Button>
        </Group>
        <Text size="xs" c="dimmed" data-column-preview>
          {order.map((name, i) => `${i} ${name}`).join(' · ')}
        </Text>
        {lost.map((line) => (
          <Text key={line} size="sm" c="orange.8" data-column-loss>
            {line}
          </Text>
        ))}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" data-submit>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
