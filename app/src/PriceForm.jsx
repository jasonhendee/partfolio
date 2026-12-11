// What a price cell opens: price and link for one part at one shop, whether the shop sells it singly
// or as a set, plus duties and taxes at an international one.
import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { allParts, listings, round, webUrl } from '../../lib/partfolio.mjs';
import { parseMoney } from './format.js';

const parsePack = (text) => {
  const t = String(text ?? '').trim();
  if (!t || t === '1') return undefined;
  if (!/^\d+$/.test(t)) throw new Error('A set size is a whole number, such as 2 for a pair.');
  return Number(t);
};

export function PriceForm({ g, part, shop }) {
  const current = part.prices?.[shop] ?? {};
  const intl = g.shops[shop].international === true;
  const rowQty = part.qty > 0 ? part.qty : 1;
  // Duties and taxes are typed as the shop's checkout shows them for the whole line, and stored per
  // listing so they still hold when the quantity changes.
  const lineCount = (pack) => listings(rowQty, { pack });
  const asLine = (each) => (each == null ? '' : round(each * lineCount(current.pack)));
  const [v, setV] = useState({ price: current.price ?? '', pack: current.pack ?? '', url: current.url ?? '', duties: asLine(current.duties), taxes: asLine(current.taxes) });
  const field = (name, props) => <TextInput name={name} value={v[name]} onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })} size="sm" {...props} />;
  const pack = (() => {
    try {
      return parsePack(v.pack);
    } catch {
      return undefined;
    }
  })();
  const count = lineCount(pack);
  const forLine = part.qty > 1 || pack ? ` for ${count === 1 ? `the ${pack ? 'set' : 'item'}` : `all ${count}${pack ? ' sets' : ''}`}` : '';

  const save = () => {
    g.setEditing(null);
    g.edit((p) => {
      const target = allParts(p).find((x) => x.id === part.id);
      target.prices ??= {};
      const price = parseMoney(v.price);
      if (price === undefined) return void delete target.prices[shop];
      const next = { price };
      const size = parsePack(v.pack);
      if (size) next.pack = size;
      const url = webUrl(v.url);
      if (url) next.url = url;
      if (intl)
        for (const key of ['duties', 'taxes']) {
          const line = parseMoney(v[key]);
          if (line) next[key] = +(line / lineCount(size)).toFixed(4);
        }
      target.prices[shop] = next;
    });
  };

  return (
    <form
      aria-label={`Price of ${part.name} at ${g.shops[shop].name}`}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Stack gap="xs" mt="xs" className="price-form">
        <Group gap="xs" grow align="flex-start">
          {field('price', { label: pack ? `Price for a set of ${pack}` : 'Unit price', inputMode: 'decimal', 'data-autofocus': true, onFocus: (e) => e.currentTarget.select() })}
          {field('pack', { label: 'Sold as a set of', placeholder: '1', inputMode: 'numeric', maw: 110 })}
        </Group>
        {pack && part.qty > 0 ? (
          <Text size="xs" c="dimmed" data-pack-note>
            {part.qty} needed means buying {count} {count === 1 ? 'set' : 'sets'}.
          </Text>
        ) : null}
        {intl && (
          <Group gap="xs" grow>
            {field('duties', { label: `Duties${forLine}`, inputMode: 'decimal' })}
            {field('taxes', { label: `Taxes${forLine}`, inputMode: 'decimal' })}
          </Group>
        )}
        {field('url', { label: 'Link', type: 'url', placeholder: 'https://' })}
        <Group gap="xs" mt={4} justify="space-between">
          <Text size="xs" c="dimmed">
            Empty price removes it
          </Text>
          <Button size="xs" type="submit" data-submit>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
