import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/dates/styles.layer.css';
import './styles.css';
import { ActionIcon, Alert, Anchor, AppShell, Button, Center, Container, Group, List, Loader, MantineProvider, Menu, Stack, Text, createTheme, DEFAULT_THEME } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useHash, useWindowEvent } from '@mantine/hooks';
import { ModalsProvider, useModals } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { IconCloudCheck, IconCloudUpload, IconDotsVertical, IconFlask, IconLock, IconLogout, IconRobot, IconSettings, IconGitMerge } from '@tabler/icons-react';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { backupAfter } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { ConnectPage } from './Connect.jsx';
import { connection, disconnect, resetDemo } from './github.js';
import { AGENTS_TITLE, AgentsPage } from './AgentsPage.jsx';
import { PRIVACY_TITLE, PrivacyPage } from './PrivacyPage.jsx';
import { ProjectPage } from './ProjectPage.jsx';
import { ProjectsPage } from './ProjectsPage.jsx';
import { SettingsDialog } from './SettingsPage.jsx';
import { ShopsPage } from './ShopsPage.jsx';
import { Dialog } from './Dialog.jsx';
import { Arrivals } from './Arrivals.jsx';
import { Refresh, askConfirm, notify } from './ui.jsx';

const theme = createTheme({
  primaryColor: 'blue',
  // Warnings (late parts, missing prices, old prices, a failed back up) use one color, apart from
  // the legend's: change it here to change every warning.
  colors: { warn: DEFAULT_THEME.colors.red },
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

// Routes that open as a dialog over the page instead of replacing it.
const DIALOGS = ['settings', 'agents', 'privacy'];

// A dialog of text to read, such as the privacy notes.
function ReadingDialog({ opened, icon, title, onClose, children }) {
  return (
    <Dialog kind="page" icon={icon} opened={opened} onClose={onClose} title={title}>
      {opened ? children : null}
    </Dialog>
  );
}

function App() {
  useWindowEvent('mouseover', showFullText);
  useWindowEvent('focusin', selectOnFocus);
  useWindowEvent('mouseup', keepSelection);
  const [hash] = useHash();
  const [rev, setRev] = useState(0);
  const { modals: open } = useModals();
  // Files may change on disk while the window is in the background, such as an agent's edit.
  const pullIn = async () => {
    if (open.length) return;
    if (await api.refresh()) setRev((r) => r + 1);
  };
  useWindowEvent('focus', pullIn);
  // The web app also looks at GitHub every minute while it is in front, for edits from another device,
  // but never while the owner is typing or has a box open, so nothing changes under them.
  useEffect(() => {
    if (!api.HOSTED) return;
    const timer = setInterval(() => {
      const busy = document.activeElement?.closest?.('input, textarea, select, [contenteditable], [role=dialog], .mantine-Popover-dropdown, .mantine-Menu-dropdown');
      if (document.visibilityState === 'visible' && !busy && !document.querySelector('.mantine-Popover-dropdown, .mantine-Menu-dropdown')) pullIn();
    }, 60_000);
    return () => clearInterval(timer);
  }, [open.length]);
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

  // Settings, the agent tips and privacy open as dialogs over the page the owner was on, which stays
  // where it was underneath. `dialog` is which one, and `tab` the Settings section.
  const [current, dialog, tab] = (() => {
    const [r, ...rest] = hash.replace(/^#\/?/, '').split('/');
    return DIALOGS.includes(r) ? [null, r, rest[0] || 'general'] : [hash, null, null];
  })();
  const setting = dialog === 'settings' ? tab : null;
  const behind = useRef('#/');
  if (current != null) behind.current = current || '#/';
  const under = current ?? behind.current;
  const [route, groupId, projectId] = under.replace(/^#\/?/, '').split('/');
  const close = () => location.replace(under);
  // Closing Settings reloads the page underneath, so what changed shows at once.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && setting == null) setRev((r) => r + 1);
    wasOpen.current = setting != null;
  }, [setting]);
  const page =
    route === 'p' ? (
      <ProjectPage key={under} groupId={groupId} projectId={projectId} />
    ) : route === 'shops' ? (
      <ShopsPage key="shops" />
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
            <img src={`${import.meta.env.BASE_URL}partfolio.svg`} alt="" width="22" height="22" /> <span className="brand-word">Partfolio</span>
          </Anchor>
          <Group gap={4} wrap="nowrap">
            {nav('#/', 'Projects', route === '' || route === undefined)}
            {nav('#/shops', 'Shops', route === 'shops')}
          </Group>
          <Group ml="auto" gap="md" wrap="nowrap">
            <RestartNotice />
            <Arrivals rev={rev} onSaved={() => setRev((r) => r + 1)} />
            <Backup />
            <ActionIcon component="a" href="#/settings" variant={setting ? 'light' : 'subtle'} color={setting ? 'blue' : 'gray'} aria-label="Settings" title="Settings" data-settings-link>
              <IconSettings size={18} />
            </ActionIcon>
            <AccountMenu />
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main className="main">
        <Refresh.Provider value={rev}>
          <DemoBanner />
          {page}
          <SettingsDialog opened={setting != null} tab={setting} onTab={(t) => location.replace(`#/settings/${t}`)} onClose={close} />
          <ReadingDialog opened={dialog === 'agents'} icon={IconRobot} title={AGENTS_TITLE} onClose={close}>
            <AgentsPage />
          </ReadingDialog>
          <ReadingDialog opened={dialog === 'privacy'} icon={IconLock} title={PRIVACY_TITLE} onClose={close}>
            <PrivacyPage />
          </ReadingDialog>
        </Refresh.Provider>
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
    <Text size="xs" c="warn.8" fw={600} data-restart>
      Partfolio was updated. Close its window and start it again.
    </Text>
  );
}

// How long changes have waited for a back up, and how hard the button asks for one.
const HOUR = 3600_000;
function urgency(since) {
  const age = since ? Date.now() - new Date(since).getTime() : 0;
  if (age >= 24 * HOUR) return { color: 'red', variant: 'filled', label: `Back up (${Math.floor(age / (24 * HOUR))}d)` };
  if (age >= HOUR) return { color: 'warn', variant: 'filled', label: 'Back up' };
  return { color: 'warn', variant: 'light', label: 'Back up' };
}

// Every change is saved at once: to the data folder in the local app, to this browser in the web
// app. This shows what is not on GitHub yet and backs it up in one click. Unless Settings turns it
// off, it also backs up on its own once the owner stops editing for a while, or leaves the app.
// While a back up keeps failing, it asks harder the longer changes wait.
function Backup() {
  const [state, setState] = useState(null);
  const [after, setAfter] = useState(0);
  const [busy, setBusy] = useState(false);
  const [clash, setClash] = useState(null);
  const [, tick] = useState(0);
  const check = useCallback(async () => {
    setState(await api.backupStatus());
    setAfter(backupAfter(await api.load('settings').catch(() => null)));
  }, []);
  useEffect(() => {
    check();
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, [check]);
  useWindowEvent('partfolio:saved', check);
  useWindowEvent('focus', check);
  const pending = state?.repo ? state.changed + state.ahead : 0;
  // `quiet` is a back up the app started itself: it says nothing when it works, and when it can't,
  // the button stays for the owner to click.
  const run = async (keep, quiet) => {
    setClash(null);
    setBusy(true);
    try {
      setState(await api.backup(keep));
      if (!quiet) notify(state.remote ? 'Backed up to GitHub.' : 'Saved a snapshot. This data folder has no GitHub remote to push to.', 'info');
    } catch (e) {
      if (quiet) setState({ ...(await api.backupStatus()), failed: true });
      else {
        if (e.clash) setClash(e.clash);
        else notify(e.message);
        await check();
      }
    }
    setBusy(false);
  };
  const auto = after > 0 && pending > 0 && !busy && !clash && !state?.failed;
  // Each save starts the wait again, so a burst of edits becomes one commit.
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => run(undefined, true), after * 60_000);
    return () => clearTimeout(timer);
  }, [auto, after, state]);
  // Leaving the app, such as switching tabs or closing the laptop, backs up what is waiting.
  useEffect(() => {
    if (!auto) return;
    const leave = () => document.visibilityState === 'hidden' && run(undefined, true);
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, [auto]);
  if (!state?.repo) return null;
  const choice = (
    <Dialog icon={IconGitMerge} color="warn" opened={Boolean(clash)} onClose={() => setClash(null)} title="Changed in two places" data-clash>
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
    </Dialog>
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
  // Waiting for its own back up, the button stays quiet; once one fails, or with it off, it asks.
  const waitingOnItsOwn = after > 0 && !state.failed && !state.clash?.length;
  const look = waitingOnItsOwn ? { color: 'gray', variant: 'subtle', label: busy ? 'Backing up' : 'Back up now' } : urgency(state.since);
  const waiting = state.since ? ` since ${new Date(state.since).toLocaleString()}` : '';
  const soon = waitingOnItsOwn ? `. Backs up on its own after ${after === 1 ? 'a minute' : `${after} minutes`} without an edit` : '';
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
        title={(state.changed ? `${state.changed} changed file${state.changed === 1 ? '' : 's'} not on GitHub yet${waiting}` : 'Saved here, not pushed to GitHub yet') + soon}
      >
        {look.label}
      </Button>
    </>
  );
}

const inDemo = () => api.HOSTED && Boolean(connection()?.demo);

// Leaving the demo forgets it and goes to the page for connecting a repo.
async function leaveDemo() {
  if (!(await askConfirm('Leave the demo', 'Leave the demo and connect your own repo? What you changed in the demo will be lost.', 'Leave demo'))) return;
  disconnect();
  location.replace('#/');
  location.reload();
}

// The demo says plainly where its lists live, with a way to start over or to connect for real.
function DemoBanner() {
  if (!inDemo()) return null;
  const reset = async () => {
    if (!(await askConfirm('Reset the demo', 'Put the demo back the way it started? What you changed in it will be lost.', 'Reset'))) return;
    resetDemo();
    location.reload();
  };
  return (
    <Alert variant="light" color="blue" mb="md" p="xs" icon={<IconFlask size={18} />} data-demo>
      <Group gap="xs" justify="space-between">
        <Text size="sm" flex="1 1 320px">
          This is a demo. Your changes stay only in this browser, and can vanish whenever it clears its storage. To keep your own lists, connect a private GitHub repo.
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Button size="compact-sm" variant="subtle" onClick={reset} data-demo-reset>
            Reset demo
          </Button>
          <Button size="compact-sm" onClick={leaveDemo} data-demo-leave>
            Connect your own repo
          </Button>
        </Group>
      </Group>
    </Alert>
  );
}

// The web app's menu: tips for using an agent with your data, and disconnecting this browser.
function AccountMenu() {
  const auth = api.HOSTED && connection();
  if (!auth) return null;
  const leave = async () => {
    if (auth.demo) return leaveDemo();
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
        <Menu.Label>{auth.demo ? 'Demo' : auth.repo}</Menu.Label>
        <Menu.Item component="a" href="#/agents" rightSection={<IconRobot size={14} />}>
          Use your own AI agent
        </Menu.Item>
        <Menu.Item component="a" href="#/privacy" rightSection={<IconLock size={14} />}>
          Privacy
        </Menu.Item>
        <Menu.Item color="red" rightSection={<IconLogout size={14} />} onClick={leave} data-disconnect>
          {auth.demo ? 'Leave demo' : 'Disconnect'}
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
        <PrivacyPage heading />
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
