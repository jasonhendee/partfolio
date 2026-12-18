// Spent and remaining as one bar, wherever the app shows them: the page's Total card, each section,
// and each shop's total. Each amount is in the legend's text color over its part of a thin bar drawn
// like its legend swatch: the pale fill and the edge. Spent is Ordered and remaining is Needed, read
// from the same variables, so changing the legend changes every bar.
import { Box, Group, Paper, Text } from '@mantine/core';

// Whole amounts for a narrow bar: "$69", then "$1.2K" from a thousand.
export function shortMoney(n, currency = 'USD') {
  const big = Math.abs(n) >= 1000;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: big ? 1 : 0, ...(big ? { notation: 'compact' } : {}) }).format(n);
}

const HALVES = [
  ['spent', 'var(--ordered-bar-text)', 'var(--ordered-bg)', 'var(--ordered-swatch-edge)', 'left'],
  ['remaining', 'var(--best-bar-text)', 'var(--best-bg)', 'var(--best-swatch-edge)', 'right'],
];

// The bar is split in exact proportion to the amounts, with each amount above its own end, so a
// small half keeps its true share however wide its number is. A half with nothing in it is left out,
// so a bar with nothing spent is all remaining, and one with nothing at all isn't drawn. `show`
// formats the amounts in the bar; pointing at it gives the exact ones.
export function SpendBar({ $, show = $, spent, remaining, words, size = 'xs', style, ...attrs }) {
  const amounts = { spent, remaining };
  const halves = HALVES.filter(([key]) => Math.round(amounts[key] * 100));
  if (!halves.length) return null;
  return (
    <Box
      style={style}
      fz={size}
      fw={500}
      lh={size === 'xs' ? '14px' : '18px'}
      className="tabular nowrap"
      title={`${$(spent)} spent, ${$(remaining)} remaining, ${$(spent + remaining)} total`}
      data-spend-bar
      {...attrs}
    >
      <Box display="flex" mb={1} style={{ justifyContent: halves.length > 1 ? 'space-between' : halves[0][4] === 'left' ? 'flex-start' : 'flex-end' }}>
        {halves.map(([key, c]) => (
          <Box key={key} component="span" c={c} px={4} data-half={key}>
            <span data-amount>{show(amounts[key])}</span>
            {words ? ` ${key}` : null}
          </Box>
        ))}
      </Box>
      <Box display="flex" style={{ gap: 2 }}>
        {halves.map(([key, , bg, edge]) => (
          <Box key={key} component="span" display="block" h={5} miw={3} bg={bg} style={{ flex: `${amounts[key]} 1 0`, border: `1px solid ${edge}`, borderRadius: 2 }} />
        ))}
      </Box>
    </Box>
  );
}

// The page's Total card: the total, then the bar with its amounts named, which teaches the bar everywhere else.
export const SpendStat = ({ $, spent, remaining }) => (
  <Paper withBorder radius="md" px="sm" py={6} miw={280} className="stat" data-spend-stat>
    <Group justify="space-between" gap="md" wrap="nowrap" mb={4}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={500}>
        Totals
      </Text>
      <Text fw={700} fz="lg" lh={1.3} className="tabular" data-total>
        {$(spent + remaining)}
      </Text>
    </Group>
    <SpendBar $={$} spent={spent} remaining={remaining} words size="sm" />
  </Paper>
);
