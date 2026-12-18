// What a price cell opens: price and link for one part at one shop, whether the shop sells it singly
// or as a set, how many days it takes to arrive, plus duties and taxes at an international one. Left
// blank, those are estimated from the shop's rates; typed from the cart, they are checked against the rates.
// A part still to buy can be pinned to the shop, so the plan buys it there even when another is cheaper.
import { Alert, Anchor, Button, Checkbox, Group, Stack, Text, TextInput } from '@mantine/core';
import { IconClock, IconPin, IconReceipt } from '@tabler/icons-react';
import { useState } from 'react';
import { allParts, isTaxed, kindOf, listings, plan, round, staleDays, taxRate, webUrl } from '../../lib/partfolio.mjs';
import { ago, fullDay, isStale, parseMoney, pct, today } from './format.js';
import { openOrderForm } from './Orders.jsx';
import { notify } from './ui.jsx';

const parseDays = (text) => {
  const t = String(text ?? '').trim();
  if (!t) return undefined;
  if (!/^\d+$/.test(t)) throw new Error('Arrives in takes a whole number of days, such as 2.');
  return Number(t);
};

const parsePack = (text) => {
  const t = String(text ?? '').trim();
  if (!t || t === '1') return undefined;
  if (!/^\d+$/.test(t)) throw new Error('A set size is a whole number, such as 2 for a pair.');
  return Number(t);
};

// `close` closes the form for good, where saving may instead go back, as a phone's part sheet does.
export function PriceForm({ g, part, shop, close = () => g.setEditing(null) }) {
  const current = part.prices?.[shop] ?? {};
  const intl = g.shops[shop].international === true;
  const rowQty = part.qty > 0 ? part.qty : 1;
  // Duties and taxes are typed as the shop's checkout shows them for the whole line, and stored per
  // listing so they still hold when the quantity changes.
  const lineCount = (pack) => listings(rowQty, { pack });
  const asLine = (each) => (each == null ? '' : round(each * lineCount(current.pack)));
  const [v, setV] = useState({ price: current.price ?? '', pack: current.pack ?? '', days: current.days ?? '', url: current.url ?? '', duties: asLine(current.duties), taxes: asLine(current.taxes), pin: part.pin === shop });
  const field = (name, props) => <TextInput name={name} value={v[name]} onChange={(e) => setV({ ...v, [name]: e.currentTarget.value })} size="sm" {...props} />;
  const pack = (() => {
    try {
      return parsePack(v.pack);
    } catch {
      return undefined;
    }
  })();
  const count = lineCount(pack);
  // The shop's rates for this row, and what the typed price makes of them for the whole line.
  const shopInfo = g.shops[shop];
  const rates = { duties: shopInfo.duty ?? 0, taxes: isTaxed(g.settings, shopInfo, kindOf(part)) ? taxRate(g.settings, shopInfo) : 0 };
  const lineBase = (() => {
    try {
      const p = parseMoney(v.price);
      return p == null ? null : p * count;
    } catch {
      return null;
    }
  })();
  const estimateOf = (key) => (lineBase && rates[key] ? round(lineBase * rates[key]) : null);
  // A typed amount that disagrees with the rate by more than 1%, as the rate it implies.
  const implied = (key) => {
    try {
      const typed = parseMoney(v[key]);
      if (!lineBase || typed == null || !rates[key]) return null;
      const rate = typed / lineBase;
      return Math.abs(rate - rates[key]) > rates[key] * 0.01 && Math.abs(typed - lineBase * rates[key]) > 0.02 ? +rate.toFixed(4) : null;
    } catch {
      return null;
    }
  };
  const words = { duties: ['duty', 'duty rate'], taxes: ['tax', 'tax rate'] };
  const useRate = (key, rate) =>
    g.editShops((all) => {
      if (key === 'duties') all[shop].duty = rate;
      else all[shop].tax = rate;
    });
  const forLine = part.qty > 1 || pack ? ` for ${count === 1 ? `the ${pack ? 'set' : 'item'}` : `all ${count}${pack ? ' sets' : ''}`}` : '';

  // Editing this one price on a fresh copy of the project.
  const editPrice = (change) => {
    g.setEditing(null);
    g.edit((p) => {
      const target = allParts(p).find((x) => x.id === part.id);
      target.prices ??= {};
      change(target.prices);
    });
  };
  const old = isStale(current.seen, staleDays(g.settings, shopInfo));
  const confirm = () => editPrice((prices) => (prices[shop].seen = today()));
  const remove = () => {
    g.setEditing(null);
    g.edit((p) => apply(p, undefined));
  };
  // The price as typed, ready to store, or undefined when it is blank. Throws on a bad entry.
  const typed = () => {
    const price = parseMoney(v.price);
    if (price === undefined) return undefined;
    const next = { price, seen: today() };
    const size = parsePack(v.pack);
    if (size) next.pack = size;
    const days = parseDays(v.days);
    if (days !== undefined) next.days = days;
    const url = webUrl(v.url);
    if (url) next.url = url;
    if (intl)
      for (const key of ['duties', 'taxes']) {
        const line = parseMoney(v[key]);
        if (line !== undefined) next[key] = +(line / lineCount(size)).toFixed(4);
      }
    return next;
  };
  // A pin needs a price at its shop, so a price taken away takes this shop's pin with it.
  const apply = (p, next) => {
    const target = allParts(p).find((x) => x.id === part.id);
    target.prices ??= {};
    if (next) target.prices[shop] = next;
    else delete target.prices[shop];
    if (next && v.pin) target.pin = shop;
    else if (target.pin === shop) delete target.pin;
  };
  const save = () => {
    g.setEditing(null);
    g.edit((p) => apply(p, typed()));
  };
  // A row still to buy can be ordered from here, with the rest of what's cheapest at this shop. The
  // price as typed is saved first, so a price entered here can be ordered at once.
  const orderable = part.qty > 0 && !g.ordered.has(part.id);
  const record = async () => {
    let next;
    try {
      next = typed();
    } catch (e) {
      return notify(e.message);
    }
    close();
    if (!(await g.edit((p) => apply(p, next)))) return;
    // The order form opens on the project as just saved, which this render hasn't seen yet.
    const project = structuredClone(g.project);
    apply(project, next);
    openOrderForm({ ...g, project, result: plan(g.settings, g.shops, project, g.orders) }, shop, null, allParts(project).find((x) => x.id === part.id));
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
        {old ? (
          <Alert color="warn" variant="light" p="xs" icon={<IconClock size={16} />} data-seen-alert>
            <Text size="xs" title={fullDay(current.seen)}>
              Seen {ago(current.seen)}. Still {g.$(current.price)}?
            </Text>
            <Button size="compact-xs" variant="white" color="warn" mt={6} onClick={confirm} data-confirm-seen>
              Yes, still current
            </Button>
          </Alert>
        ) : null}
        <Group gap="xs" grow align="flex-start">
          {field('price', { label: pack ? `Price for a set of ${pack}` : 'Unit price', inputMode: 'decimal', 'data-autofocus': true })}
          {field('pack', { label: 'Sold as a set of', placeholder: '1', inputMode: 'numeric' })}
        </Group>
        {pack && part.qty > 0 ? (
          <Text size="xs" c="dimmed" data-pack-note>
            {part.qty} needed means buying {count} {count === 1 ? 'set' : 'sets'}.
          </Text>
        ) : null}
        {intl && (
          <Group gap="xs" grow>
            {field('duties', { label: `Duties${forLine}`, inputMode: 'decimal', placeholder: estimateOf('duties') != null ? `est. ${g.$(estimateOf('duties'))}` : undefined })}
            {field('taxes', { label: `Taxes${forLine}`, inputMode: 'decimal', placeholder: estimateOf('taxes') != null ? `est. ${g.$(estimateOf('taxes'))}` : undefined })}
          </Group>
        )}
        {intl && (rates.duties || rates.taxes) && !String(v.duties).trim() && !String(v.taxes).trim() ? (
          <Text size="xs" c="dimmed" data-estimate-note>
            Estimated from {shopInfo.name}'s rates. Paste the duties and taxes from your cart to check them.
          </Text>
        ) : null}
        {intl
          ? ['duties', 'taxes'].map((key) => {
              const rate = implied(key);
              if (rate == null) return null;
              return (
                <Text key={key} size="xs" c="warn.8" data-rate-check={key}>
                  Your cart's {words[key][0]} is {pct(rate)} of the price; {shopInfo.name}'s {words[key][1]} is {pct(rates[key])}.{' '}
                  <Anchor component="button" type="button" size="xs" onClick={() => useRate(key, rate)} data-use-rate={key}>
                    Use {pct(rate)}
                  </Anchor>
                </Text>
              );
            })
          : null}
        {field('url', { label: 'Link', type: 'url', placeholder: 'https://' })}
        <Group gap="xs" justify="space-between" align="flex-end" wrap="nowrap">
          {field('days', { label: 'Arrives in', placeholder: '–', inputMode: 'numeric', rightSection: <Text size="xs" c="dimmed">days</Text>, rightSectionWidth: 44, 'data-days': true })}
          {orderable ? (
            <Button size="xs" variant="light" leftSection={<IconReceipt size={14} />} onClick={record} disabled={!String(v.price).trim()} flex="none" data-record-order>
              Record order
            </Button>
          ) : null}
        </Group>
        {orderable ? (
          <Checkbox
            size="xs"
            checked={v.pin}
            onChange={(e) => setV({ ...v, pin: e.currentTarget.checked })}
            disabled={!String(v.price).trim()}
            label={
              <Group gap={4} wrap="nowrap" component="span">
                <IconPin size={12} />
                Pin: buy it here even when another shop is cheaper
              </Group>
            }
            data-pin
          />
        ) : null}
        <Group gap="xs" mt={4} justify="space-between" wrap="nowrap">
          <Text size="xs" c="dimmed" title={current.seen ? fullDay(current.seen) : undefined} data-seen>
            {current.seen && !old ? `Seen ${ago(current.seen)}` : ''}
          </Text>
          <Group gap={4} wrap="nowrap">
            {current.price !== undefined ? (
              <Button size="xs" variant="subtle" color="red" onClick={remove} data-remove-price>
                Remove
              </Button>
            ) : null}
            <Button size="xs" type="submit" data-submit>
              Save
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}
