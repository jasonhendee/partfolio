// The web app's first page: connects this browser to the owner's private GitHub repo.
import { Anchor, Button, Container, List, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import { connect } from './github.js';

// A name for this device's key, such as "iPhone Safari". Browsers don't share the device's own name.
function deviceName() {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${device} ${browser}`;
}

// "owner/name" from what the owner typed: a name, owner/name or the repo's address.
const repoOf = (text) =>
  text
    .trim()
    .replace(/^https?:\/\/github\.com\//, '')
    .replace(/\.git$|\/$/g, '');

export function ConnectPage({ onConnected }) {
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const repoName = repoOf(repo).split('/')[1] || 'partfolio-data';
  const keyLink = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `${repoName} · ${deviceName()}`.slice(0, 40),
    description: 'Lets Partfolio on this device read and save your parts lists in this one repo.',
    expires_in: '366',
    contents: 'write',
  })}`;

  async function submit(e) {
    e.preventDefault();
    const full = repoOf(repo);
    if (!/^[\w.-]+\/[\w.-]+$/.test(full)) return setError('Type your repo as yourname/partfolio-data.');
    setBusy(true);
    setError(null);
    try {
      await connect(full, token.trim());
      await onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Container size={560} py="xl" data-connect>
      <Stack gap="lg">
        <Stack gap={6} align="center">
          <img src={`${import.meta.env.BASE_URL}partfolio.svg`} alt="" width="48" height="48" />
          <Title order={2}>Partfolio</Title>
          <Text c="dimmed" ta="center">
            Your parts lists, with the cheapest shop for every part.
          </Text>
        </Stack>
        <Text>
          Partfolio keeps your lists in a private repo, a folder in your own free GitHub account that only you can see. This page needs a key that opens that one repo and
          nothing else. The key stays in this browser.
        </Text>
        <List type="ordered" spacing="sm">
          <List.Item>
            <Anchor href="https://github.com/signup" target="_blank">
              Make a free GitHub account
            </Anchor>
            . Skip this if you have one.
          </List.Item>
          <List.Item>
            <Anchor href="https://github.com/new?name=partfolio-data&visibility=private" target="_blank">
              Make your private repo
            </Anchor>
            . Keep it Private, leave everything else as it is, and click Create repository. Do this once, not on every device.
          </List.Item>
          <List.Item>
            <Anchor href={keyLink} target="_blank" data-key-link>
              Make a key for this device
            </Anchor>
            . Under Repository access, choose Only select repositories and pick your repo. Click Generate token, then copy the key.
          </List.Item>
          <List.Item>Paste both here.</List.Item>
        </List>
        <form onSubmit={submit}>
          <Stack gap="sm">
            <TextInput label="Your repo" placeholder="yourname/partfolio-data" value={repo} onChange={(e) => setRepo(e.currentTarget.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
            <PasswordInput label="Your key" placeholder="github_pat_..." value={token} onChange={(e) => setToken(e.currentTarget.value)} required />
            {error && (
              <Text c="red" size="sm" data-connect-error>
                {error}
              </Text>
            )}
            <Button type="submit" loading={busy}>
              Connect
            </Button>
          </Stack>
        </form>
        <Stack gap={4}>
          <Text fw={600}>How this works</Text>
          <List size="sm" spacing={4}>
            <List.Item>Your lists go only between this browser and GitHub. Partfolio has no server of its own and never sees them.</List.Item>
            <List.Item>Changes save in this browser right away. Back up sends them to GitHub, so your other devices get them.</List.Item>
            <List.Item>Each device gets its own key. Never send a key to anyone. To cut a device off, delete its key on GitHub.</List.Item>
            <List.Item>
              On an iPhone or iPad, add Partfolio to your Home Screen. Safari may clear a website's saved data after a week without a visit, and that would lose changes you
              hadn't backed up.
            </List.Item>
          </List>
        </Stack>
      </Stack>
    </Container>
  );
}
