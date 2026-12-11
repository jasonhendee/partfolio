import { ActionIcon, Button, Group, Table, Text } from '@mantine/core';
import { IconArrowRight, IconPlus, IconTrash } from '@tabler/icons-react';
import { Fragment } from 'react';
import { allParts, plan, round, slug } from '../../lib/garage.mjs';
import * as api from './api.js';
import { money, plural, today } from './format.js';
import { loadAll } from './records.js';
import { EditCell, Page, Problem, Stat, askConfirm, askForm, usePage } from './ui.jsx';

const COLUMNS = [
  ['name', 'Project', 'col-name'],
  ['remaining', 'Remaining', 'num'],
  ['spent', 'Spent', 'num'],
  ['toBuy', 'To buy', 'num'],
  ['parts', 'Parts', 'num'],
  ['shops', 'Shops', 'num'],
  ['added', 'Added', 'col-date'],
  ['modified', 'Modified', 'col-when'],
  ['menu', '', 'col-menu'],
];
const day = (iso) => (iso ? new Date(`${iso}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const when = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function ProjectsPage() {
  const { data, error, act } = usePage(loadAll);
  if (!data) return <Problem error={error} />;
  const { garage, shops, groups, projects } = data;
  const $ = (n) => money(n, garage.currency);
  const rows = projects.map(({ group, id, project }) => {
    const result = plan(garage, shops, project);
    const parts = allParts(project).filter((p) => p.qty > 0);
    const modified = group.projects.find((p) => p.id === id)?.modified;
    return { group, id, name: project.name, added: project.added, modified, parts: parts.length, toBuy: Object.keys(result.best).length + result.unpriced.length, shops: project.shops.length, remaining: result.remaining, spent: result.spent };
  });
  const total = (key) => round(rows.reduce((s, r) => s + r[key], 0));

  const newProject = (groupId) =>
    act(async () => {
      const v = await askForm({
        title: 'New project',
        submit: 'Create',
        fields: [
          { name: 'name', label: 'Project, such as "Front brakes"', required: true },
          { name: 'group', label: 'For', type: 'select', value: groupId ?? groups[0]?.id ?? '', options: [...[...groups].sort(byName).map((g) => [g.id, g.name]), ['', 'Something new…']] },
          { name: 'newGroup', label: 'What is it for? Such as "Pickup truck" or "3D printer"', required: true, showIf: (x) => x.group === '' },
        ],
      });
      if (!v) return;
      let gid = v.group;
      if (!gid) {
        gid = slug(v.newGroup);
        if (!gid || groups.some((g) => g.id === gid)) throw new Error(`Pick another name; "${v.newGroup}" is taken or empty.`);
        await api.edit(`groups/${gid}`, () => ({ name: v.newGroup.trim() }));
      }
      const id = slug(v.name);
      if (!id || groups.find((g) => g.id === gid)?.projects.some((p) => p.id === id)) throw new Error(`Pick another name; "${v.name}" is taken or empty.`);
      await api.edit(`projects/${gid}/${id}`, () => ({ name: v.name.trim(), added: today(), shops: [], sections: [{ name: 'Parts', parts: [] }] }));
      location.hash = `#/p/${gid}/${id}`;
    });

  const remove = async (r) => {
    if (!(await askConfirm('Delete project', `Delete "${r.name}" with all its parts, prices and orders? This can't be undone here, but a backed up copy stays in GitHub's history.`, 'Delete'))) return;
    act(() => api.remove(`projects/${r.group.id}/${r.id}`));
  };

  const groupRows = (group) => {
    const mine = rows.filter((r) => r.group.id === group.id);
    return (
      <Fragment key={group.id}>
        <Table.Tr className="section" data-group={group.id}>
          <Table.Th colSpan={COLUMNS.length}>
            <Group gap="sm" wrap="nowrap" className="section-head">
              <EditCell
                value={group.name}
                inputClass="section-name"
                aria-label="Name"
                onCommit={(text) => text.trim() && act(() => api.edit(`groups/${group.id}`, (g) => void (g.name = text.trim())))}
              />
              <Text size="xs" c="dimmed" className="nowrap">
                {plural(mine.length, 'project')}
              </Text>
              <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => newProject(group.id)}>
                Project
              </Button>
            </Group>
          </Table.Th>
        </Table.Tr>
        {mine.sort(byName).map((r) => (
          <Table.Tr key={r.id} className="row" data-project={`${group.id}/${r.id}`}>
            <Table.Td className="col-name">
              <Group gap={0} wrap="nowrap">
                <EditCell
                  value={r.name}
                  aria-label={`Name of ${r.name}`}
                  data-key={`project:${group.id}/${r.id}:name`}
                  style={{ flex: 1, minWidth: 0 }}
                  onCommit={(typed) => typed.trim() && act(() => api.edit(`projects/${group.id}/${r.id}`, (p) => void (p.name = typed.trim())))}
                />
                <ActionIcon component="a" href={`#/p/${group.id}/${r.id}`} variant="subtle" aria-label={`Open ${r.name}`} title={`Open ${r.name}`} mx={4} data-action="open-project">
                  <IconArrowRight size={16} />
                </ActionIcon>
              </Group>
            </Table.Td>
            <Table.Td className="num pad" fw={600}>
              {$(r.remaining)}
            </Table.Td>
            <Table.Td className="num pad">{$(r.spent)}</Table.Td>
            <Table.Td className="num pad">{r.toBuy}</Table.Td>
            <Table.Td className="num pad">{r.parts}</Table.Td>
            <Table.Td className="num pad">{r.shops}</Table.Td>
            <Table.Td className="pad nowrap">{day(r.added)}</Table.Td>
            <Table.Td className="pad nowrap" title={r.modified}>
              {r.modified ? when(r.modified) : ''}
            </Table.Td>
            <Table.Td className="col-menu">
              <ActionIcon variant="subtle" color="gray" aria-label={`Delete ${r.name}`} title={`Delete ${r.name}`} onClick={() => remove(r)}>
                <IconTrash size={16} />
              </ActionIcon>
            </Table.Td>
          </Table.Tr>
        ))}
      </Fragment>
    );
  };

  return (
    <Page
      title="Projects"
      stats={[
        <Stat key="r" label="Remaining" value={$(total('remaining'))} main data-remaining />,
        <Stat key="s" label="Spent" value={$(total('spent'))} />,
      ]}
      tools={[
        <Button key="add" leftSection={<IconPlus size={16} />} onClick={() => newProject()} data-action="add-project">
          Project
        </Button>,
      ]}
    >
      {groups.length ? (
        <Table className="grid list" stickyHeader verticalSpacing={0} horizontalSpacing={0} fz="sm">
          <Table.Thead>
            <Table.Tr className="heads">
              {COLUMNS.map(([key, label, cls]) => (
                <Table.Th key={key} className={cls}>
                  {label}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{[...groups].sort(byName).map(groupRows)}</Table.Tbody>
        </Table>
      ) : (
        <Text c="dimmed" ta="center" p="xl">
          Start a project for anything with parts: a truck, a mower, a 3D printer.
        </Text>
      )}
    </Page>
  );
}
