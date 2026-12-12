// Every project, under what it is for: a table on a wide screen, one line per project on a phone.
// A row opens its project; renaming and deleting sit in its menu.
import { ActionIcon, Button, Group, Menu, Progress, Table, Text, UnstyledButton } from '@mantine/core';
import { IconDotsVertical, IconPencil, IconPlus, IconTrash, IconFolder, IconFolders } from '@tabler/icons-react';
import { Fragment } from 'react';
import { allParts, plan, projectOrders, round, slug } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { byName, day, money, plural, today, when } from './format.js';
import { loadAll } from './records.js';
import { Page, Problem, Stat, askConfirm, askForm, usePage, usePhone } from './ui.jsx';

const COLUMNS = [
  ['name', 'Project', 'col-name'],
  ['progress', 'Bought', 'col-progress'],
  ['remaining', 'Remaining', 'num'],
  ['spent', 'Spent', 'num'],
  ['toBuy', 'To buy', 'num'],
  ['modified', 'Modified', 'col-when'],
];

export function ProjectsPage() {
  const { data, error, act } = usePage(loadAll);
  const phone = usePhone();
  if (!data) return <Problem error={error} />;
  const { settings, shops, groups, projects, orders } = data;
  const $ = (n) => money(n, settings.currency);
  const rows = projects.map(({ group, id, ref, project }) => {
    const result = plan(settings, shops, project, projectOrders(orders, ref));
    const parts = allParts(project).filter((p) => p.qty > 0);
    const modified = group.projects.find((p) => p.id === id)?.modified;
    return { group, id, name: project.name, added: project.added, modified, parts: parts.length, toBuy: Object.keys(result.best).length + result.unpriced.length, shops: project.shops.length, remaining: result.remaining, spent: result.spent };
  });
  const total = (key) => round(rows.reduce((s, r) => s + r[key], 0));

  const newProject = (groupId) =>
    act(async () => {
      const v = await askForm({
        icon: IconFolder,
        title: 'Add a project',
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
    act(async () => {
      await api.remove(`projects/${r.group.id}/${r.id}`);
      // Its orders go too. An order that also has other projects' parts keeps those.
      const ref = `${r.group.id}/${r.id}`;
      if (!Object.values(orders).some((o) => o.items?.some((i) => i.project === ref))) return;
      await api.edit('orders', (all) => {
        for (const [id, o] of Object.entries(all)) {
          const left = (o.items ?? []).filter((i) => i.project !== ref);
          if (!left.length) delete all[id];
          else if (left.length < o.items.length) o.items = left;
        }
      });
    });
  };
  const rename = async (r) => {
    const v = await askForm({ icon: IconFolder, title: 'Rename project', fields: [{ name: 'name', label: 'Name', value: r.name, required: true }] });
    if (v?.name.trim()) act(() => api.edit(`projects/${r.group.id}/${r.id}`, (p) => void (p.name = v.name.trim())));
  };
  const renameGroup = async (group) => {
    const v = await askForm({ icon: IconFolders, title: 'Rename', fields: [{ name: 'name', label: 'What these projects are for', value: group.name, required: true }] });
    if (v?.name.trim()) act(() => api.edit(`groups/${group.id}`, (g) => void (g.name = v.name.trim())));
  };
  const p = { $, phone, rename, remove, renameGroup, newProject };
  const sorted = [...groups].sort(byName).map((group) => ({ group, mine: rows.filter((r) => r.group.id === group.id).sort(byName) }));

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
        phone ? (
          <div className="phone-parts">
            {sorted.map(({ group, mine }) => (
              <section key={group.id} data-group={group.id}>
                <GroupHead p={p} group={group} count={mine.length} />
                {mine.map((r) => (
                  <div key={r.id} className="phone-part phone-project" data-project={`${group.id}/${r.id}`}>
                  <UnstyledButton component="a" href={`#/p/${group.id}/${r.id}`} className="phone-project-link">
                    <div className="phone-part-name">
                      <Text size="sm">{r.name}</Text>
                      <Text size="xs" c="dimmed">
                        {[r.toBuy ? `${r.toBuy} to buy` : 'nothing to buy', r.modified && day(r.modified.slice(0, 10))].filter(Boolean).join(' · ')}
                      </Text>
                    </div>
                    <div className="phone-best">
                      <Text size="sm" fw={650} className="tabular">
                        {$(r.remaining)}
                      </Text>
                      {r.spent ? (
                        <Text size="xs" c="dimmed" className="tabular">
                          {$(r.spent)} spent
                        </Text>
                      ) : null}
                    </div>
                  </UnstyledButton>
                  <ProjectMenu p={p} r={r} />
                  </div>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <Table className="grid list projects" stickyHeader verticalSpacing={0} horizontalSpacing={0} fz="sm">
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
              {sorted.map(({ group, mine }) => (
                <Fragment key={group.id}>
                  <Table.Tr className="section" data-group={group.id}>
                    <Table.Th colSpan={COLUMNS.length}>
                      <GroupHead p={p} group={group} count={mine.length} />
                    </Table.Th>
                    <Table.Th className="col-menu">
                      <GroupMenu p={p} group={group} />
                    </Table.Th>
                  </Table.Tr>
                  {mine.map((r) => (
                    <ProjectRow key={r.id} p={p} r={r} />
                  ))}
                </Fragment>
              ))}
            </Table.Tbody>
          </Table>
        )
      ) : (
        <Text c="dimmed" ta="center" p="xl">
          Start a project for anything with parts: a truck, a mower, a 3D printer.
        </Text>
      )}
    </Page>
  );
}

function GroupHead({ p, group, count }) {
  return (
    <Group gap="sm" wrap="nowrap" className={p.phone ? 'phone-section' : 'section-head'}>
      <Text fw={700} size="sm" truncate data-group-name>
        {group.name}
      </Text>
      <Text size="xs" c="dimmed" className="nowrap" ml={p.phone ? 'auto' : undefined}>
        {plural(count, 'project')}
      </Text>
      {p.phone ? <GroupMenu p={p} group={group} /> : null}
    </Group>
  );
}

function GroupMenu({ p, group }) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label={`${group.name} options`} data-group-menu={group.id}>
          <IconDotsVertical size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => p.newProject(group.id)} rightSection={<IconPlus size={14} />}>
          Add a project
        </Menu.Item>
        <Menu.Item onClick={() => p.renameGroup(group)} rightSection={<IconPencil size={14} />}>
          Rename
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

// One project. Clicking anywhere but its menu opens it.
function ProjectRow({ p, r }) {
  const href = `#/p/${r.group.id}/${r.id}`;
  const cost = r.spent + r.remaining;
  const share = cost ? Math.round((r.spent / cost) * 100) : 0;
  return (
    <Table.Tr className="row clickable" data-project={`${r.group.id}/${r.id}`} onClick={() => (location.hash = href)}>
      <Table.Td className="col-name pad">
        <a href={href} className="row-link" onClick={(e) => e.stopPropagation()}>
          {r.name}
        </a>
      </Table.Td>
      <Table.Td className="pad col-progress" title={cost ? `${share}% of ${p.$(cost)} bought` : 'No prices yet'}>
        {cost ? <Progress value={share} size="sm" radius="xl" aria-label={`${share}% bought`} /> : null}
      </Table.Td>
      <Table.Td className="num pad" fw={600}>
        {p.$(r.remaining)}
      </Table.Td>
      <Table.Td className="num pad">{p.$(r.spent)}</Table.Td>
      <Table.Td className="num pad">{r.toBuy}</Table.Td>
      <Table.Td className="pad nowrap" title={r.modified}>
        {when(r.modified)}
      </Table.Td>
      <Table.Td className="col-menu" onClick={(e) => e.stopPropagation()}>
        <ProjectMenu p={p} r={r} />
      </Table.Td>
    </Table.Tr>
  );
}

function ProjectMenu({ p, r }) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label={`${r.name} options`} data-project-menu={`${r.group.id}/${r.id}`}>
          <IconDotsVertical size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => p.rename(r)} rightSection={<IconPencil size={14} />}>
          Rename
        </Menu.Item>
        <Menu.Item color="red" onClick={() => p.remove(r)} rightSection={<IconTrash size={14} />}>
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
