// Exactly where your data is kept and where it goes. A dialog at #/privacy, and a page of its own
// before connecting.
import { Anchor, Code, List, Stack, Text, Title } from '@mantine/core';

const SOURCE = import.meta.env.VITE_SOURCE || 'https://github.com/jasonhendee/partfolio';
const GITHUB_PRIVACY = 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement';

export const PRIVACY_TITLE = 'Privacy: where your data is kept';

// `heading` shows the title, for the page before connecting; a dialog has its own.
export function PrivacyPage({ heading }) {
  return (
    <Stack gap="md" data-privacy>
      {heading ? <Title order={2}>{PRIVACY_TITLE}</Title> : null}
      <Text>
        Partfolio has no server or database of its own. It's a web page that runs in your browser. Your lists are kept in two places you control: your private GitHub repo,
        and this browser.
      </Text>

      <Title order={4}>In your GitHub repo</Title>
      <Text>
        Your repo holds your lists as plain files: <Code>settings.json</Code>, <Code>shops.json</Code>, <Code>orders.json</Code>, and a folder for each group and project. The repo is private, so
        only you, and anyone you invite to it, can see it. GitHub keeps it under{' '}
        <Anchor href={GITHUB_PRIVACY} target="_blank">
          GitHub's privacy statement
        </Anchor>
        .
      </Text>

      <Title order={4}>In this browser</Title>
      <Text>Partfolio uses this browser's local storage, which stays on this device. It uses no cookies. It keeps:</Text>
      <List spacing={4}>
        <List.Item>
          <Code>partfolio:auth</Code>: your repo's name, its main branch's name, and this device's key.
        </List.Item>
        <List.Item>
          <Code>partfolio:copy</Code>: a copy of your repo's files, plus your changes that aren't backed up yet.
        </List.Item>
        <List.Item>
          <Code>partfolio-collapsed:…</Code> and <Code>partfolio-legend</Code>: which sections you collapsed, and which rows the legend shows.
        </List.Item>
        <List.Item>
          <Code>partfolio:demo</Code>: the demo's sample lists and your changes to them, only if you tried the demo. The demo talks to nothing, not even GitHub.
        </List.Item>
      </List>

      <Title order={4}>Where it goes</Title>
      <List spacing={4}>
        <List.Item>
          Your browser talks only to GitHub, at <Code>api.github.com</Code>, over an encrypted connection. It uses your key to read your files and to back up your
          changes.
        </List.Item>
        <List.Item>The page carries a security rule that blocks it from contacting anything else, so even a bug couldn't send your lists somewhere else.</List.Item>
        <List.Item>Links you click, such as a shop's listing or a tracking number, open in a new tab like any other link.</List.Item>
      </List>

      <Title order={4}>What Partfolio's author can see</Title>
      <Text>
        Nothing. There's no analytics, tracking or advertising. The page itself is served by GitHub Pages, which, like any website host, sees your IP address when you
        load it. See{' '}
        <Anchor href={GITHUB_PRIVACY} target="_blank">
          GitHub's privacy statement
        </Anchor>
        .
      </Text>

      <Title order={4}>Who else could read it</Title>
      <Text>
        Anyone who can use this browser on this device, and browser extensions you've allowed to read web pages. If you share a computer, disconnect when you're done.
      </Text>

      <Title order={4}>Your key</Title>
      <Text>
        It opens only your one repo, can only read and change its files, and expires after a year. You can see and delete your keys on GitHub at any time, under{' '}
        <Anchor href="https://github.com/settings/personal-access-tokens" target="_blank">
          Settings, Fine-grained tokens
        </Anchor>
        .
      </Text>

      <Title order={4}>Removing your data</Title>
      <List spacing={4}>
        <List.Item>
          <b>Disconnect</b>, in the <b>⋮</b> menu, removes the key and the copy from this browser. Changes that aren't backed up are lost.
        </List.Item>
        <List.Item>Deleting the key on GitHub cuts that device off, even if you no longer have it.</List.Item>
        <List.Item>Deleting your repo on GitHub removes your lists entirely.</List.Item>
      </List>

      <Title order={4}>Check for yourself</Title>
      <Text>
        Partfolio's{' '}
        <Anchor href={SOURCE} target="_blank">
          source code
        </Anchor>{' '}
        is public. If you run Partfolio on your own computer instead, your lists stay in its <Code>data</Code> folder, and the app accepts connections only from that
        computer.
      </Text>
    </Stack>
  );
}
