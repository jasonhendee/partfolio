// What a price cell opens: unit price and link for one part at one shop, plus tax free at a domestic
// shop, or duties and taxes at an international one.
import { Button, Checkbox, Group, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { allParts, round } from '../../lib/garage.mjs';
import { parseMoney } from './format.js';

export function PriceForm({ g, part, shop }) {
  const current = part.prices?.[shop] ?? {};
  const intl = g.shops[shop].international === true;
  // Duties and taxes are typed as the shop's checkout shows them, for the row's whole quantity, and
  // stored per unit so they still hold when the quantity changes.
  const lineQty = part.qty > 0 ? part.qty : 1;
  const asLine = (unit) => (unit == null ? '' : round(unit * lineQty));
  const [v, setV] = useState({ price: current.price ?? '', url: current.url ?? '', duties: asLine(current.duties), taxes: asLine(current.taxes), taxFree: current.taxFree === true });
  const field = (name, props) => <TextInput name={name} value={v[name]} onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })} size="sm" {...props} />;
  const forQty = part.qty > 1 ? ` for all ${part.qty}` : '';

  const save = () => {
    g.setEditing(null);
    g.edit((p) => {
      const target = allParts(p).find((x) => x.id === part.id);
      target.prices ??= {};
      const price = parseMoney(v.price);
      if (price === undefined) return void delete target.prices[shop];
      const next = { price };
      const url = String(v.url).trim();
      if (url) next.url = url;
      if (intl)
        for (const key of ['duties', 'taxes']) {
          const line = parseMoney(v[key]);
          if (line) next[key] = +(line / lineQty).toFixed(4);
        }
      else if (v.taxFree) next.taxFree = true;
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
        {field('price', { label: 'Unit price', description: 'Leave empty to remove this price', inputMode: 'decimal', 'data-autofocus': true, onFocus: (e) => e.currentTarget.select() })}
        {intl ? (
          <Group gap="xs" grow>
            {field('duties', { label: `Duties${forQty}`, inputMode: 'decimal' })}
            {field('taxes', { label: `Taxes${forQty}`, inputMode: 'decimal' })}
          </Group>
        ) : (
          <Checkbox name="taxFree" label="Tax free at this shop" checked={v.taxFree} onChange={(e) => setV({ ...v, taxFree: e.currentTarget.checked })} />
        )}
        {field('url', { label: 'Link', type: 'url', placeholder: 'https://' })}
        <Group gap="xs" mt={4} justify="flex-end">
          <Button size="xs" type="submit" data-submit>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
