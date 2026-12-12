import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/dates/styles.layer.css';
import './styles.css';
import { ActionIcon, Anchor, AppShell, Button, Center, Container, Group, List, Loader, MantineProvider, Menu, Modal, Stack, Text, createTheme } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useHash, useWindowEvent } from '@mantine/hooks';
import { ModalsProvider, useModals } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { IconCloudCheck, IconCloudUpload, IconDotsVertical, IconLock, IconLogout, IconRobot, IconSettings } from '@tabler/icons-react';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as api from './api.js';
import { ConnectPage } from './Connect.jsx';
import { connection, disconnect } from './github.js';
import { AgentsPage } from './AgentsPage.jsx';
import { PrivacyPage } from './PrivacyPage.jsx';
import { ProjectPage } from './ProjectPage.jsx';
import { ProjectsPage } from './ProjectsPage.jsx';
import { SettingsPage } from './SettingsPage.jsx';
import { ShopsPage } from './ShopsPage.jsx';
import { Refresh, notify } from './ui.jsx';

const theme = createTheme({
  primaryColor: 'blue',
  defaultRadius: 'md',
  cursorType: 'pointer',
  // Mantine's own scroll areas match the page's scroll bars: thin, and only while scrolling.
  // Every calendar marks today (styled in styles.css).
  components: {
    ScrollArea: { defaultProps: { type: 'scroll', scrollbarSize: 4, scrollHideDelay: 900 } },
    DatePickerInput: { defaultProps: { highlightToday: true } },
  },
});

// Text cut off with an ellipsis shows in full as a tooltip on hover. A tooltip set here is marked so
// it can be taken away when the text fits again; tooltips the app sets itself are left alone.
function showFullText(e) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  const cut = el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis';
  const text = (el instanceof HTMLInputElement ? el.value : el.textContent).trim();
  if (cut && text && (!el.title || el.dataset.fullText)) {
    el.title = text;
    el.dataset.fullText = '1';
  } else if (!cut && el.dataset.fullText) {
    el.removeAttribute('title');
    delete el.dataset.fullText;
  }
}

// Shows an element's scroll bar while it scrolls, and for a moment after (styles.css).
const scrollTimers = new WeakMap();
window.addEventListener(
  'scroll',
  (e) => {
    const el = e.target === document ? document.documentElement : e.target;
    if (!(el instanceof Element)) return;
    el.setAttribute('data-scrolling', '');
    clearTimeout(scrollTimers.get(el));
    scrollTimers.set(el, setTimeout(() => el.removeAttribute('data-scrolling'), 900));
  },
  { capture: true, passive: true },
);

// Clicking or tabbing into a text or number field selects what's in it, ready to copy or type over.
// The mouseup that ends the click would put the caret back, so the first one on the field is ignored.
// Notes and other multi-line fields keep the caret where it lands.
const SELECTS = new Set(['text', 'number', 'search', 'url', 'email', 'tel']);
let justFocused = null;
function selectOnFocus(e) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || !SELECTS.has(el.type) || el.readOnly) return;
  el.select();
  justFocused = el;
}
function keepSelection(e) {
  if (justFocused && e.target === justFocused && justFocused.selectionStart !== justFocused.selectionEnd) e.preventDefault();
  justFocused = null;
}

function App() {
  useWindowEvent('mouseover', showFullText);
  useWindowEvent('focusin', selectOnFocus);
  useWindowEvent('mouseup', keepSelection);
  const [hash] = useHash();
  const [rev, setRev] = useState(0);
  const { modals: open } = useModals();
  // Files may change on disk while the window is in the background, such as an agent's edit.
  useWindowEvent('focus', async () => {
    if (open.length) return;
    if (await api.refresh()) setRev((r) => r + 1);
  });
  // Cmd+Z undoes the last saved change and Cmd+Shift+Z redoes it, the same as a spreadsheet. Text
  // the owner is still typing, and open forms, keep the browser's own undo.
  useWindowEvent('keydown', async (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.altKey) return;
    if (e.target.closest?.('form, [role=dialog], [data-dirty]')) return;
    e.preventDefault();
    const redo = e.shiftKey;
    try {
      if (await (redo ? api.redo() : api.undo())) notify(redo ? 'Redone.' : 'Undone. Press Cmd+Shift+Z to redo.', 'info');
      else notify(redo ? 'Nothing to redo.' : 'Nothing to undo.', 'info');
    } catch (err) {
      notify(err.message);
    }
    setRev((r) => r + 1);
  });

  const [route, groupId, projectId] = hash.replace(/^#\/?/, '').split('/');
  const page =
    route === 'p' ? (
      <ProjectPage key={hash} groupId={groupId} projectId={projectId} />
    ) : route === 'shops' ? (
      <ShopsPage key="shops" />
    ) : route === 'settings' ? (
      <SettingsPage key="settings" />
    ) : route === 'agents' ? (
      <AgentsPage key="agents" />
    ) : route === 'privacy' ? (
      <PrivacyPage key="privacy" />
    ) : (
      <ProjectsPage key="projects" />
    );
  const nav = (href, label, current) => (
    <Button component="a" href={href} variant={current ? 'light' : 'subtle'} color={current ? 'blue' : 'gray'} size="compact-sm" fw={current ? 600 : 500} aria-current={current ? 'page' : undefined}>
      {label}
    </Button>
  );

  return (
    <AppShell header={{ height: 48 }} padding={{ base: 'sm', sm: 'md' }}>
      <AppShell.Header>
        <Group h="100%" px="md" gap="lg" wrap="nowrap">
          <Anchor href="#/" c="dark" fw={700} underline="never" className="brand">
            <img src={`${import.meta.env.BASE_URL}partfolio.svg`} alt="" width="22" height="22" /> Partfolio
          </Anchor>
          <Group gap={4} wrap="nowrap">
            {nav('#/', 'Projects', route === '' || route === undefined)}
            {nav('#/shops', 'Shops', route === 'shops')}
          </Group>
          <Group ml="auto" gap="md" wrap="nowrap">
            <RestartNotice />
            <Backup />
            <ActionIcon component="a" href="#/settings" variant={route === 'settings' ? 'light' : 'subtle'} color={route === 'settings' ? 'blue' : 'gray'} aria-label="Settings" title="Settings" aria-current={route === 'settings' ? 'page' : undefined} data-settings-link>
              <IconSettings size={18} />
            </ActionIcon>
            <AccountMenu />
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main className="main">
        <Refresh.Provider value={rev}>{page}</Refresh.Provider>
      </AppShell.Main>
    </AppShell>
  );
}

// Partfolio's code can change while it runs, such as after an update. The pages then run new code
// against the old server, so ask for a restart.
function RestartNotice() {
  const [stale, setStale] = useState(false);
  const check = useCallback(async () => setStale(await api.appStale()), []);
  useEffect(() => {
    check();
  }, [check]);
  useWindowEvent('focus', check);
  if (!stale) return null;
  if (api.HOSTED)
    return (
      <Button size="compact-sm" variant="subtle" onClick={() => location.reload()} data-restart>
        New version. Reload
      </Button>
    );
  return (
    <Text size="xs" c="orange.8" fw={600} data-restart>
      Partfolio was updated. Close its window and start it again.
    </Text>
  );
}

// How long changes have waited for a back up, and how hard the button asks for one.
const HOUR = 3600_000;
function urgency(since) {
  const age = since ? Date.now() - new Date(since).getTime() : 0;
  if (age >= 24 * HOUR) return { color: 'red', variant: 'filled', label: `Back up (${Math.floor(age / (24 * HOUR))}d)` };
  if (age >= HOUR) return { color: 'orange', variant: 'filled', label: 'Back up' };
  return { color: 'orange', variant: 'light', label: 'Back up' };
}

// Every change is saved at once: to the data folder in the local app, to this browser in the web
// app. This shows what is not on GitHub yet, backs it up in one click, and asks harder the longer
// changes wait.
function Backup() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [clash, setClash] = useState(null);
  const [, tick] = useState(0);
  const check = useCallback(async () => setState(await api.backupStatus()), []);
  useEffect(() => {
    check();
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, [check]);
  useWindowEvent('partfolio:saved', check);
  useWindowEvent('focus', check);
  if (!state?.repo) return null;
  const pending = state.changed + state.ahead;
  const run = async (keep) => {
    setClash(null);
    setBusy(true);
    try {
      setState(await api.backup(keep));
      notify(state.remote ? 'Backed up to GitHub.' : 'Saved a snapshot. This data folder has no GitHub remote to push to.', 'info');
    } catch (e) {
      if (e.clash) setClash(e.clash);
      else notify(e.message);
      await check();
    }
    setBusy(false);
  };
  const choice = (
    <Modal opened={Boolean(clash)} onClose={() => setClash(null)} title="Changed in two places" data-clash>
      <Stack>
        <Text size="sm">These files changed on GitHub, maybe on another device, and here too since the last back up:</Text>
        <List size="sm">
          {clash?.map((p) => (
            <List.Item key={p}>{p}</List.Item>
          ))}
        </List>
        <Text size="sm">Pick whose version to keep for these files. Everything else backs up as usual.</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => run('github')} data-keep="github">
            Keep GitHub's
          </Button>
          <Button onClick={() => run('mine')} data-keep="mine">
            Keep mine
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
  if (!pending)
    return (
      <Group gap={4} c="dimmed" wrap="nowrap" data-backup="clean" title="Everything is on GitHub">
        <IconCloudCheck size={16} />
        <Text size="xs" visibleFrom="sm">
          Backed up
        </Text>
      </Group>
    );
  const look = urgency(state.since);
  const waiting = state.since ? ` since ${new Date(state.since).toLocaleString()}` : '';
  return (
    <>
      {choice}
      <Button
        size="compact-sm"
        variant={look.variant}
        color={look.color}
        leftSection={<IconCloudUpload size={16} />}
        loading={busy}
        onClick={() => run()}
        data-backup="pending"
        title={state.changed ? `${state.changed} changed file${state.changed === 1 ? '' : 's'} not on GitHub yet${waiting}` : 'Saved here, not pushed to GitHub yet'}
      >
        {look.label}
      </Button>
    </>
  );
}

// The web app's menu: tips for using an agent with your data, and disconnecting this browser.
function AccountMenu() {
  const auth = api.HOSTED && connection();
  if (!auth) return null;
  const leave = async () => {
    const { changed } = await api.backupStatus();
    const lose = changed ? ` ${changed} change${changed === 1 ? '' : 's'} not backed up yet will be lost.` : '';
    if (!window.confirm(`Disconnect this browser from ${auth.repo}? You'll need your key to connect again.${lose}`)) return;
    disconnect();
    location.reload();
  };
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" aria-label="Menu" data-account>
          <IconDotsVertical size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{auth.repo}</Menu.Label>
        <Menu.Item component="a" href="#/agents" rightSection={<IconRobot size={14} />}>
          Use your own AI agent
        </Menu.Item>
        <Menu.Item component="a" href="#/privacy" rightSection={<IconLock size={14} />}>
          Privacy
        </Menu.Item>
        <Menu.Item color="red" rightSection={<IconLogout size={14} />} onClick={leave} data-disconnect>
          Disconnect
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

// The web app shows the connect page until this browser has a key, then opens its copy of the repo.
let opening;
function Root() {
  const [ready, setReady] = useState(!api.HOSTED);
  const [connected, setConnected] = useState(!api.HOSTED || Boolean(connection()));
  const start = useCallback(async () => {
    opening ??= api.open().then((problem) => (problem ? notify(`${problem.message} Showing what this browser has.`) : api.setUp().catch((e) => notify(e.message))));
    await opening;
    setConnected(true);
    setReady(true);
  }, []);
  useEffect(() => {
    if (api.HOSTED && connected && !ready) start();
  }, [connected, ready, start]);
  const [hash] = useHash();
  if (!connected && hash.startsWith('#/privacy'))
    return (
      <Container size={720} py="xl">
        <Anchor href="#/" size="sm">
          Back to connecting
        </Anchor>
        <PrivacyPage />
      </Container>
    );
  if (!connected) return <ConnectPage onConnected={start} />;
  if (!ready)
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  return <App />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MantineProvider theme={theme} forceColorScheme="light">
      <DatesProvider settings={{ firstDayOfWeek: 0 }}>
        <ModalsProvider>
          <Notifications position="bottom-center" />
          <Root />
        </ModalsProvider>
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
