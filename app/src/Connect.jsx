// The web app's first page: connects this browser to the owner's private GitHub repo.
import { Anchor, Button, Container, Image, List, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import { connect, startDemo } from './github.js';

const help = (file) => `${import.meta.env.BASE_URL}help/${file}`;

// A name for this device's key, such as "iPhone Safari". Browsers don't share the device's own name.
function deviceName() {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${device} ${browser}`;
}

// "owner/name" from the repo's address as copied from the browser, or null when it isn't one.
export function repoOf(text) {
  const m = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

const Shot = ({ file, alt, width }) => <Image src={help(file)} alt={alt} w={width} maw="100%" radius="sm" mt={8} style={{ border: '1px solid var(--mantine-color-gray-3)' }} />;

export function ConnectPage({ onConnected }) {
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const repo = repoOf(address);
  const keyLink = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `${repo?.split('/')[1] ?? 'partfolio-data'} · ${deviceName()}`.slice(0, 40),
    description: 'Lets Partfolio on this device read and save your parts lists in this one repo.',
    expires_in: '365',
    contents: 'write',
  })}`;

  async function submit(e) {
    e.preventDefault();
    if (!repo) return setError("That doesn't look like a repo's address. Copy it from your browser's address bar on your repo's page, as in step 3.");
    setBusy(true);
    setError(null);
    try {
      await connect(repo, token.trim());
      await onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Container size={640} py="xl" data-connect>
      <form onSubmit={submit}>
        <Stack gap="lg">
          <Stack gap={6} align="center">
            <img src={`${import.meta.env.BASE_URL}partfolio.svg`} alt="" width="48" height="48" />
            <Title order={2}>Partfolio</Title>
            <Text c="dimmed" ta="center" style={{ textWrap: 'balance' }}>
              Your parts lists, with the cheapest shop for every part.
            </Text>
          </Stack>
          <Stack gap={6} align="center">
            <Button
              variant="light"
              onClick={() => {
                startDemo();
                onConnected();
              }}
              data-try-demo
            >
              Try the demo
            </Button>
            <Stack gap={0} align="center">
              <Text size="sm" fw={500} c="dimmed">
                No account needed
              </Text>
              {/* Balanced lines, so the sentence never leaves a word or two alone on the last one. */}
              <Text size="xs" c="dimmed" ta="center" style={{ textWrap: 'balance' }}>
                Two sample lists, a car's repairs and a Christmas list, kept only in this browser.
              </Text>
            </Stack>
          </Stack>
          <Text>
            Partfolio keeps your lists in a private repo, a folder in your own free GitHub account that only you can see. This page needs a key that opens that one repo
            and nothing else. The key stays in this browser.{' '}
            <Anchor href="#/privacy" target="_blank" data-privacy-link>
              How your data is kept
            </Anchor>
          </Text>
          <List type="ordered" spacing="lg">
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
              . Keep it <b>Private</b>, leave everything else as it is, and click <b>Create repository</b>. Do this once, not on every device.
            </List.Item>
            <List.Item>
              Copy your repo's address. On your repo's page on GitHub, copy the address from your browser's address bar, and paste it here.
              <Shot file="repo-address.png" alt="The browser's address bar showing a repo's address, github.com/yourname/partfolio-data" width={420} />
              <TextInput
                mt="sm"
                label="Your repo's address"
                placeholder="https://github.com/…/partfolio-data"
                value={address}
                onChange={(e) => setAddress(e.currentTarget.value)}
                error={address.trim() && !repo ? 'Paste the whole address, starting with github.com' : null}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                required
                data-repo-address
              />
            </List.Item>
            <List.Item>
              <Anchor href={keyLink} target="_blank" data-key-link>
                Make a key for this device
              </Anchor>
              . That opens GitHub's key page with its name, permission and expiry filled in. Then:
              <List type="ordered" listStyleType="lower-alpha" spacing="md" mt="xs">
                <List.Item>
                  Under <b>Repository access</b>, choose <b>Only select repositories</b>, click <b>Select repositories</b> and pick your repo.
                  <Shot file="key-repository-access.png" alt="Repository access set to Only select repositories, with the data repo picked" width={460} />
                </List.Item>
                <List.Item>
                  Under <b>Permissions</b>, check that <b>Contents</b> says <b>Access: Read and write</b>. If Contents isn't there, click <b>Add permissions</b>, choose{' '}
                  <b>Contents</b> and set it to <b>Read and write</b>. Leave Metadata as it is.
                  <Shot file="key-permissions.png" alt="Permissions with Contents set to Read and write, and Metadata read-only" width={460} />
                </List.Item>
                <List.Item>
                  Click <b>Generate token</b> at the bottom of the page, and copy the key. GitHub shows it only once.
                </List.Item>
              </List>
            </List.Item>
            <List.Item>
              Paste the key here, and connect.
              <PasswordInput mt="sm" w="100%" label="Your key" placeholder="github_pat_..." value={token} onChange={(e) => setToken(e.currentTarget.value)} required data-key />
            </List.Item>
          </List>
          {error && (
            <Text c="red" size="sm" data-connect-error>
              {error}
            </Text>
          )}
          <Button type="submit" loading={busy}>
            Connect
          </Button>
          <Text size="sm" c="dimmed">
            Each device gets its own key, so repeat steps 3 to 5 on your phone or another computer. Never send a key to anyone. To cut a device off, delete its key on
            GitHub. On an iPhone or iPad, add Partfolio to your Home Screen, so Safari keeps changes you haven't backed up yet.
          </Text>
        </Stack>
      </form>
    </Container>
  );
}
