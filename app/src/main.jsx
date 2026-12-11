import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import './styles.css';
import { Anchor, AppShell, Button, Group, MantineProvider, createTheme } from '@mantine/core';
import { useHash, useWindowEvent } from '@mantine/hooks';
import { ModalsProvider, useModals } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as api from './api.js';
import { ProjectPage } from './ProjectPage.jsx';
import { ProjectsPage } from './ProjectsPage.jsx';
import { ShopsPage } from './ShopsPage.jsx';
import { Refresh, notify } from './ui.jsx';

const theme = createTheme({ primaryColor: 'blue', defaultRadius: 'md' });

function App() {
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
            <img src="/icon.svg" alt="" width="22" height="22" /> Garage
          </Anchor>
          <Group gap={4} wrap="nowrap">
            {nav('#/', 'Projects', route === '' || route === undefined)}
            {nav('#/shops', 'Shops', route === 'shops')}
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main className="main">
        <Refresh.Provider value={rev}>{page}</Refresh.Provider>
      </AppShell.Main>
    </AppShell>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MantineProvider theme={theme} forceColorScheme="light">
      <ModalsProvider>
        <Notifications position="bottom-center" />
        <App />
      </ModalsProvider>
    </MantineProvider>
  </StrictMode>,
);
