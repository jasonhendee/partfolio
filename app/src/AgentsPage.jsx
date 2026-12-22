// Tips for working on your data with your own AI agent, such as Claude Code or Codex. Shown in a
// dialog, at #/agents.
import { Anchor, Button, Code, CopyButton, List, Stack, Text, Title } from '@mantine/core';
import { connection } from './github.js';

const SOURCE = import.meta.env.VITE_SOURCE || 'https://github.com/jasonhendee/partfolio';

export const AGENTS_TITLE = 'Use your own AI agent';

export function AgentsPage() {
  const repo = connection()?.repo ?? 'yourname/partfolio-data';
  const guide = `${SOURCE.replace('https://github.com/', 'https://raw.githubusercontent.com/')}/main/AGENTS.md`;
  const prompt = `This folder is my Partfolio data. Read ${guide} for the file formats and rules. Only change what I ask for. When you're done, commit and push.`;
  return (
    <Stack gap="md" data-agents>
      <Text>
        Your lists are plain files in your GitHub repo, so any AI agent that works with files can read them, answer questions and make changes you ask for. It uses your own
        GitHub sign-in, never your Partfolio key.
      </Text>
      <Title order={4}>Set it up once</Title>
      <List type="ordered" spacing="xs">
        <List.Item>
          Copy your repo to your computer: <Code>git clone https://github.com/{repo}.git</Code>
        </List.Item>
        <List.Item>Open that folder in your agent, such as Claude Code or Codex.</List.Item>
        <List.Item>
          Start each chat with this, so the agent knows the rules:
          <Code block mt={6} style={{ whiteSpace: 'pre-wrap' }} data-agent-prompt>
            {prompt}
          </Code>
          <CopyButton value={prompt}>
            {({ copied, copy }) => (
              <Button size="compact-xs" variant="light" mt={6} onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            )}
          </CopyButton>
        </List.Item>
      </List>
      <Title order={4}>Every time</Title>
      <List spacing="xs">
        <List.Item>Back up in Partfolio first, so the agent sees your latest changes.</List.Item>
        <List.Item>Ask the agent to pull before it starts, and to commit and push when it's done.</List.Item>
        <List.Item>Partfolio brings in the agent's changes when you open it or switch back to it.</List.Item>
        <List.Item>
          If you and the agent change the same file at once, Back up merges the two. Where you both changed the same thing, the newer change wins, and only a change it
          can't merge, such as a project one of you deleted, asks whose version to keep. Waiting for the agent to push first avoids both.
        </List.Item>
      </List>
      <Title order={4}>Want the full toolkit?</Title>
      <Text>
        Copy <Anchor href={SOURCE}>Partfolio itself</Anchor> too, and clone your repo into its <Code>data</Code> folder. Your agent can then run Partfolio's own commands to
        check your files and work out the cheapest shop for every part, the same way the app does.
      </Text>
    </Stack>
  );
}
