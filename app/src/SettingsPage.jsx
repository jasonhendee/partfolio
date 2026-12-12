// App-wide settings, in a dialog over the page the owner was on: currency, the home tax rate,
// whether shipping is taxed, what rows and sections are called, the kinds of row (such as Part and
// Service, with whether each is taxed; a shop can say otherwise for itself), when prices count as
// old, and when to back up. Each section has a link of its own, such as #/settings/prices.
import { Dialog } from './Dialog.jsx';
import { ActionIcon, Button, Checkbox, Group, NativeSelect, Radio, Stack, Switch, Table, Tabs, Text, TextInput, Title } from '@mantine/core';
import { IconLock, IconPlus, IconSettings, IconTrash, IconTags } from '@tabler/icons-react';
import { BACKUP_AFTER, PART, STALE_DAYS, allParts, backupAfter, defaultKind, kindOf, kindsOf, slug, staleDays } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { parseTax, pct, plural, sectionTermOf, termOf } from './format.js';
import { loadAll } from './records.js';
import { EditCell, Problem, askConfirm, askForm, usePage, usePhone } from './ui.jsx';

// How long to wait after the last edit before backing up on its own, in minutes; 0 is off.
const BACKUP_WAITS = [0, 1, 2, 5, 10, 30, 60];
const waitLabel = (n) => (n === 0 ? 'Only when I click Back up' : n === 60 ? 'After an hour without edits' : `After ${n === 1 ? 'a minute' : `${n} minutes`} without edits`);

// The dialog's sections, in the order they are listed.
export const SECTIONS = [
  ['general', 'General'],
  ['kinds', 'Kinds of row'],
  ['prices', 'Prices'],
  ['backup', 'Back up'],
];

// One titled part of a section, with an optional button beside the title.
const Card = ({ title, action, children }) => (
  <Stack gap="xs">
    <Group justify="space-between" wrap="nowrap">
      <Title order={2} size="h5">
        {title}
      </Title>
      {action}
    </Group>
    {children}
  </Stack>
);

// Settings as a dialog. `tab` is the section shown; `onTab` picks another, and `onClose` closes it.
export function SettingsDialog({ opened, tab, onTab, onClose }) {
  const phone = usePhone();
  return (
    <Dialog kind="page" icon={IconSettings} opened={opened} onClose={onClose} title="Settings" styles={{ body: { minHeight: phone ? undefined : 520 } }} data-settings-dialog>
      {opened ? <Settings tab={tab} onTab={onTab} /> : null}
    </Dialog>
  );
}

function Settings({ tab, onTab }) {
  const { data, error, act } = usePage(loadAll);
  const phone = usePhone();
  if (!data) return <Problem error={error} />;
  const { settings, projects } = data;
  const kinds = kindsOf(settings);
  const chosen = defaultKind(settings);
  // Rows of each kind across every project, so a kind in use can't be removed.
  const rows = Object.fromEntries(kinds.map((k) => [k.id, 0]));
  for (const { project } of projects) for (const part of allParts(project)) rows[kindOf(part)] = (rows[kindOf(part)] ?? 0) + 1;

  const edit = (change) => act(() => api.edit('settings', change));
  // Edits the kinds, writing out the list (Part included) the first time it changes.
  const editKinds = (change) =>
    edit((x) => {
      x.kinds = kindsOf(x).map((k) => ({ ...k }));
      change(x.kinds, x);
    });

  // Saves what rows or sections are called; the built-in word, or nothing, is left out.
  const saveWord = (key, typed, fallback) => {
    const word = typed.trim();
    if ((settings[key] ?? '') === (word === fallback ? '' : word)) return;
    edit((x) => (word && word !== fallback ? (x[key] = word) : delete x[key]));
  };

  const addKind = async () => {
    const v = await askForm({
      icon: IconTags,
      title: 'Add a kind',
      submit: 'Add',
      fields: [
        { name: 'name', label: 'Name, such as Service, Fee or Rental', required: true },
        {
          name: 'taxed',
          label: 'Taxed',
          type: 'select',
          value: 'yes',
          options: [
            ['yes', 'Yes, unless a shop says otherwise'],
            ['no', 'No, unless a shop says otherwise'],
          ],
        },
      ],
    });
    if (!v?.name.trim()) return;
    editKinds((list) => {
      let id = slug(v.name) || 'kind';
      for (let n = 2; list.some((k) => k.id === id); n++) id = `${slug(v.name) || 'kind'}-${n}`;
      list.push({ id, name: v.name.trim(), taxed: v.taxed === 'yes' });
    });
  };

  const removeKind = async (k) => {
    if (!(await askConfirm('Remove kind', `Remove ${k.name}? Shops that said how they tax it, or that they sell it, forget it.`, 'Remove'))) return;
    act(async () => {
      // Shops name kinds too, so drop it there first; a shop left selling nothing sells everything again.
      await api.edit('shops', (all) => {
        for (const shop of Object.values(all)) {
          if (shop.taxed) {
            delete shop.taxed[k.id];
            if (!Object.keys(shop.taxed).length) delete shop.taxed;
          }
          if (shop.offers) {
            shop.offers = shop.offers.filter((o) => o !== k.id);
            if (!shop.offers.length) delete shop.offers;
          }
        }
      });
      await api.edit('settings', (x) => {
        x.kinds = kindsOf(x).filter((o) => o.id !== k.id);
        if (x.defaultKind === k.id) delete x.defaultKind;
      });
    });
  };

  // Each section is one pane of the dialog.
  const panes = {
    general: (
      <>
        <Card title="Money and tax">
          <Group gap="md" align="flex-end">
            <TextInput
              label="Currency"
              defaultValue={settings.currency}
              maxLength={3}
              aria-label="Currency"
              data-currency
              onBlur={(e) => {
                const code = e.currentTarget.value.trim().toUpperCase();
                if (code !== settings.currency) edit((x) => void (x.currency = code));
              }}
            />
            <TextInput
              label="Home sales tax"
              defaultValue={pct(settings.homeTaxRate ?? 0)}
              inputMode="decimal"
              aria-label="Home tax rate"
              data-home-rate
              onBlur={(e) => {
                const typed = e.currentTarget.value;
                if (typed === pct(settings.homeTaxRate ?? 0)) return;
                edit((x) => {
                  const r = parseTax(typed);
                  if (typeof r !== 'number') throw new Error('Enter a rate such as 9.1%.');
                  x.homeTaxRate = r;
                });
              }}
            />
          </Group>
          <Text size="xs" c="dimmed">
            The rate where you live, for shops that collect your state's tax, such as most online shops.
          </Text>
          <Checkbox
            mt="xs"
            label="Shops charge tax on shipping"
            description="Unless a shop says otherwise in its settings."
            checked={settings.taxShipping === true}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              edit((x) => (on ? (x.taxShipping = true) : delete x.taxShipping));
            }}
            data-tax-shipping
          />
        </Card>
        <Card title="Rows and sections">
          <Group gap="xs" data-words>
            <Group gap="xs" wrap="nowrap" w={phone ? '100%' : undefined}>
              <Text fw={600} size="sm" className="nowrap">
                Each row is {termOf(null, settings).a.split(' ')[0]}
              </Text>
              <TextInput key={settings.term ?? ''} aria-label="What each row is" placeholder="Part" defaultValue={settings.term ?? ''} maxLength={30} onBlur={(e) => saveWord('term', e.currentTarget.value, 'Part')} data-settings-term />
            </Group>
            <Group gap="xs" wrap="nowrap" w={phone ? '100%' : undefined}>
              <Text fw={600} size="sm" className="nowrap">
                grouped by
              </Text>
              <TextInput key={settings.sectionTerm ?? ''} aria-label="What groups the rows" placeholder="Section" defaultValue={settings.sectionTerm ?? ''} maxLength={30} onBlur={(e) => saveWord('sectionTerm', e.currentTarget.value, 'Section')} data-settings-section-term />
            </Group>
          </Group>
          <Text size="xs" c="dimmed">
            What projects call their {termOf(null, settings).words} and the {sectionTermOf(null, settings).words} they sit in. A project can use its own words in its Fields.
          </Text>
        </Card>
      </>
    ),
    kinds: (
      <Card
        title="Kinds of row"
        action={
          <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={addKind} data-add-kind>
            Kind
          </Button>
        }
      >
        <Text size="xs" c="dimmed">
          What a row in a project can be, such as a part or a service. Each kind is taxed or not, and a shop can say otherwise or say which kinds it sells.
        </Text>
        <Radio.Group value={chosen} onChange={(id) => edit((x) => (id === PART.id ? delete x.defaultKind : (x.defaultKind = id)))}>
          <Table className="grid list kinds-table" verticalSpacing={0} horizontalSpacing={0} fz="sm" data-kinds>
            <Table.Thead>
              <Table.Tr className="heads">
                <Table.Th className="col-name">Name</Table.Th>
                <Table.Th>Taxed</Table.Th>
                <Table.Th>{phone ? 'Default' : 'New rows start as'}</Table.Th>
                <Table.Th className="num">Rows</Table.Th>
                <Table.Th className="col-menu" />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {kinds.map((k) => (
                <Table.Tr key={k.id} data-kind={k.id}>
                  <Table.Td className="col-name">
                    <EditCell
                      value={k.name}
                      aria-label={`${k.name} name`}
                      onCommit={(typed) =>
                        editKinds((list) => {
                          if (!typed.trim()) throw new Error('A kind needs a name.');
                          list.find((o) => o.id === k.id).name = typed.trim();
                        })
                      }
                    />
                  </Table.Td>
                  <Table.Td className="pad">
                    <Switch checked={k.taxed} aria-label={`${k.name} is taxed`} data-kind-taxed={k.id} onChange={(e) => editKinds((list) => void (list.find((o) => o.id === k.id).taxed = e.currentTarget.checked))} />
                  </Table.Td>
                  <Table.Td className="pad">
                    <Radio value={k.id} aria-label={`New rows start as ${k.name}`} data-kind-default={k.id} />
                  </Table.Td>
                  <Table.Td className="num pad">{rows[k.id] ?? 0}</Table.Td>
                  <Table.Td className="col-menu">
                    {k.id === PART.id ? (
                      <ActionIcon variant="subtle" color="gray" disabled aria-label="Part is always a kind" title="Part is always a kind. Rename it if you like.">
                        <IconLock size={14} />
                      </ActionIcon>
                    ) : rows[k.id] ? (
                      <ActionIcon variant="subtle" color="gray" disabled aria-label={`${k.name} is in use`} title={`${plural(rows[k.id], 'row')} ${rows[k.id] === 1 ? 'is' : 'are'} this kind. Change ${rows[k.id] === 1 ? 'it' : 'them'} to another kind first.`}>
                        <IconLock size={14} />
                      </ActionIcon>
                    ) : (
                      <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${k.name}`} data-remove-kind={k.id} onClick={() => removeKind(k)}>
                        <IconTrash size={14} />
                      </ActionIcon>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Radio.Group>
      </Card>
    ),
    prices: (
      <Card title="Old prices">
        <Checkbox
          label="Mark old prices"
          description="A clock marks a price you haven't checked in a while, so you check it before ordering. A shop can set its own number of days."
          checked={staleDays(settings) > 0}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            edit((x) => (on ? delete x.staleDays : (x.staleDays = 0)));
          }}
          data-stale-on
        />
        {staleDays(settings) > 0 ? (
          <TextInput
            key={staleDays(settings)}
            label="Old after"
            aria-label="Days before a price is old"
            defaultValue={String(staleDays(settings))}
            ml={34}
            inputMode="numeric"
            rightSection={<Text size="xs" c="dimmed" pr={8}>days</Text>}
            rightSectionWidth={44}
            data-stale-days
            onBlur={(e) => {
              const typed = e.currentTarget.value.trim();
              if (typed === String(staleDays(settings))) return;
              edit((x) => {
                const n = Number(typed);
                if (!Number.isInteger(n) || n < 1) throw new Error('Enter a whole number of days, such as 90.');
                if (n === STALE_DAYS) delete x.staleDays;
                else x.staleDays = n;
              });
            }}
          />
        ) : null}
      </Card>
    ),
    backup: (
      <Card title="Back up">
        <NativeSelect
          aria-label="When to back up"
          value={String(backupAfter(settings))}
          data={[...new Set([...BACKUP_WAITS, backupAfter(settings)])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: waitLabel(n) }))}
          onChange={(e) => {
            const n = Number(e.currentTarget.value);
            edit((x) => (n === BACKUP_AFTER ? delete x.backupAfter : (x.backupAfter = n)));
          }}
          data-backup-after
        />
        <Text size="xs" c="dimmed">
          Changes go to GitHub on their own once you stop editing for this long, and when you leave the app, so other devices see them. Each back up is one commit.
        </Text>
      </Card>
    ),
  };

  return (
    // A list down the left, as in most apps' settings; on a phone, one row across the top that scrolls sideways.
    <Tabs
      value={tab in panes ? tab : 'general'}
      onChange={onTab}
      orientation={phone ? 'horizontal' : 'vertical'}
      variant="pills"
      keepMounted={false}
      styles={{ list: phone ? { flexWrap: 'nowrap', overflowX: 'auto' } : undefined, tab: phone ? { flex: 'none' } : undefined, tabLabel: phone ? undefined : { flex: 1, textAlign: 'left' } }}
      data-settings
    >
      <Tabs.List mb={phone ? 'md' : 0}>
        {SECTIONS.map(([id, label]) => (
          <Tabs.Tab key={id} value={id} data-settings-tab={id}>
            {label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {SECTIONS.map(([id]) => (
        <Tabs.Panel key={id} value={id} pl={phone ? 0 : 'xl'}>
          <Stack gap="xl">{panes[id]}</Stack>
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
