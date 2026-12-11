import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/dates/styles.layer.css';
import './styles.css';
import { Anchor, AppShell, Button, Group, MantineProvider, Text, createTheme } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useHash, useWindowEvent } from '@mantine/hooks';
import { ModalsProvider, useModals } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { IconCloudCheck, IconCloudUpload } from '@tabler/icons-react';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as api from './api.js';
import { ProjectPage } from './ProjectPage.jsx';
import { ProjectsPage } from './ProjectsPage.jsx';
import { ShopsPage } from './ShopsPage.jsx';
import { Refresh, notify } from './ui.jsx';

const theme = createTheme({ primaryColor: 'blue', defaultRadius: 'md', cursorType: 'pointer' });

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

function App() {
  useWindowEvent('mouseover', showFullText);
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
    route === 'p' ? <ProjectPage key={hash} groupId={groupId} projectId={projectId} /> : route === 'shops' ? <ShopsPage key="shops" /> : <ProjectsPage key="projects" />;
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
            <img src="/partfolio.svg" alt="" width="22" height="22" /> Partfolio
          </Anchor>
          <Group gap={4} wrap="nowrap">
            {nav('#/', 'Projects', route === '' || route === undefined)}
            {nav('#/shops', 'Shops', route === 'shops')}
          </Group>
          <Group ml="auto" gap="md" wrap="nowrap">
            <RestartNotice />
            <Backup />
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
  return (
    <Text size="xs" c="orange.8" fw={600} data-restart>
      Partfolio was updated. Close its window and start it again.
    </Text>
  );
}

// Every change is saved to the data folder at once. This shows what is not on GitHub yet, and
// backs it up in one click.
function Backup() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => setState(await api.backupStatus()), []);
  useEffect(() => {
    check();
  }, [check]);
  useWindowEvent('partfolio:saved', check);
  useWindowEvent('focus', check);
  if (!state?.repo) return null;
  const pending = state.changed + state.ahead;
  const run = async () => {
    setBusy(true);
    try {
      setState(await api.backup());
      notify(state.remote ? 'Backed up to GitHub.' : 'Saved a snapshot. This data folder has no GitHub remote to push to.', 'info');
    } catch (e) {
      notify(e.message);
      await check();
    }
    setBusy(false);
  };
  if (!pending)
    return (
      <Group gap={4} c="dimmed" wrap="nowrap" data-backup="clean" title="Everything is on GitHub">
        <IconCloudCheck size={16} />
        <Text size="xs">Backed up</Text>
      </Group>
    );
  return (
    <Button
      size="compact-sm"
      variant="light"
      color="orange"
      leftSection={<IconCloudUpload size={16} />}
      loading={busy}
      onClick={run}
      data-backup="pending"
      title={state.changed ? `${state.changed} changed file${state.changed === 1 ? '' : 's'} not on GitHub yet` : 'Saved here, not pushed to GitHub yet'}
    >
      Back up
    </Button>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MantineProvider theme={theme} forceColorScheme="light">
      <DatesProvider settings={{ firstDayOfWeek: 0 }}>
        <ModalsProvider>
          <Notifications position="bottom-center" />
          <App />
        </ModalsProvider>
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
