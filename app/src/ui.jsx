// Pieces every page shares: page loading, notifications, dialogs, the page layout and table cells.
import { Badge, Button, Group, Input, NativeSelect, Paper, Stack, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { openConfirm, openDialog } from './Dialog.jsx';
import { notifications } from '@mantine/notifications';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// Marks each [data-sticky] element under root with data-stuck while it is held at its sticky top
// over rows scrolled beneath it, so styles.css can shade the rows at its edge. top is where the
// scrolling box starts on screen: 0 for the page.
function markStuck(root, top = 0, which = '[data-sticky]') {
  for (const el of root.querySelectorAll(which)) {
    const limit = top + parseFloat(getComputedStyle(el).top);
    const own = el.getBoundingClientRect();
    const around = el.parentElement.getBoundingClientRect();
    el.toggleAttribute('data-stuck', own.top <= limit + 0.5 && own.bottom > limit && around.top < limit - 0.5 && around.bottom > own.bottom + 0.5);
  }
}

// markStuck for a list that scrolls with the page, as on a phone. Returns the ref for the list.
export function useStuckOnPage() {
  const [root, setRoot] = useState(null);
  useEffect(() => {
    if (!root) return;
    const mark = () => markStuck(root);
    mark();
    window.addEventListener('scroll', mark, { passive: true });
    const sizes = new ResizeObserver(mark);
    sizes.observe(root);
    return () => {
      window.removeEventListener('scroll', mark);
      sizes.disconnect();
    };
  }, [root]);
  return setRoot;
}

// Marks a scrolling box with data-above and data-below while rows are hidden past its top or bottom,
// data-left while columns are hidden under the name column, and gives its visible width as --edge-w, so styles.css can shade the rows at that edge.
function useScrollEdges() {
  const [box, setBox] = useState(null);
  useEffect(() => {
    if (!box) return;
    const mark = () => {
      box.toggleAttribute('data-above', box.scrollTop > 0);
      box.toggleAttribute('data-below', box.scrollTop + box.clientHeight < box.scrollHeight - 1);
      box.toggleAttribute('data-left', box.scrollLeft > 0);
      box.style.setProperty('--edge-w', `${box.clientWidth}px`);
      // How tall a sticky header is, for what sticks just below it.
      const head = box.querySelector('thead');
      if (head) box.style.setProperty('--head-h', `${head.offsetHeight}px`);
      markStuck(box, box.getBoundingClientRect().top + box.clientTop, 'tr[data-sticky]');
    };
    mark();
    box.addEventListener('scroll', mark, { passive: true });
    // The box's size and its content's both decide what is hidden, and the content can be swapped out.
    const sizes = new ResizeObserver(mark);
    const watch = () => {
      sizes.disconnect();
      for (const el of [box, ...box.children]) sizes.observe(el);
    };
    watch();
    const swaps = new MutationObserver(watch);
    swaps.observe(box, { childList: true });
    return () => {
      box.removeEventListener('scroll', mark);
      sizes.disconnect();
      swaps.disconnect();
    };
  }, [box]);
  return setBox;
}

// The phone layout: a narrow window, or a touch screen too short for the grid, like a phone held
// sideways. styles.css repeats this query; keep the two the same.
// Escape in a search box with text in it clears the box and does nothing else, so it doesn't also
// close the dialog or popup the box is in. Mantine closes those from listeners that run first, so this
// one listens on the window as the page loads, ahead of them. Mark a search box with data-search-box.
window.addEventListener(
  'keydown',
  (e) => {
    const box = e.target;
    if (e.key !== 'Escape' || e.isComposing || !box?.matches?.('input[data-search-box]') || !box.value) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, '');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  },
  { capture: true },
);

// A part due today, marked in Arriving, on the orders list and on its order's line.
export const TodayBadge = (props) => (
  <Badge component="span" size="xs" variant="light" color="blue" style={{ verticalAlign: 1 }} data-today {...props}>
    Today
  </Badge>
);

export const PHONE = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)';
export const isPhone = () => window.matchMedia(PHONE).matches;
export const usePhone = () => useMediaQuery(PHONE, isPhone(), { getInitialValueInEffect: false });

// Bumped when files changed on disk, so the page on screen reloads.
export const Refresh = createContext(0);

// Loads a page's records and reloads them after every edit. The page remounts for each route,
// so the loader from the first render stays right.
export function usePage(loader) {
  const rev = useContext(Refresh);
  const [state, setState] = useState({});
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const n = ++latest.current;
    let next;
    try {
      next = { data: await loader() };
    } catch (error) {
      next = { error };
    }
    if (n === latest.current) setState(next);
  }, []);
  useEffect(() => {
    reload();
  }, [reload, rev]);
  // Runs an edit, shows any error instead of throwing, then reloads. True when the edit worked.
  const act = useCallback(
    async (fn) => {
      let ok = true;
      try {
        await fn();
      } catch (e) {
        ok = false;
        notify(e.message);
      }
      await reload();
      return ok;
    },
    [reload],
  );
  return { ...state, act };
}

export const Problem = ({ error }) =>
  error ? (
    <Text c="red.8" style={{ whiteSpace: 'pre-wrap' }}>
      {error.message}
    </Text>
  ) : null;

export function notify(message, kind = 'error') {
  notifications.clean();
  notifications.show({ message, color: kind === 'error' ? 'red' : 'blue', autoClose: kind === 'error' ? 6000 : 9000, 'data-notify': kind });
}

let formSeq = 0;

// A modal form, with `icon` beside its title. fields: [{ name, label, type, value, options: [[value, label]], money, required, showIf(values) }].
// derive(name, values) can return changed values as the owner types. Resolves with the values, or
// null when cancelled.
export function askForm({ icon, title, fields, submit = 'Save', derive }) {
  return new Promise((resolve) => {
    const modalId = `form-${++formSeq}`;
    const done = (values) => {
      resolve(values);
      modals.close(modalId);
    };
    openDialog('form', { modalId, icon, title, onClose: () => resolve(null), children: <FormBody fields={fields} submit={submit} derive={derive} done={done} /> });
  });
}

function FormBody({ fields, submit, derive, done }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.value == null ? '' : String(f.value)])));
  const change = (name) => (e) => {
    const next = { ...values, [name]: e.currentTarget.value };
    setValues(derive?.(name, next) ?? next);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        done(values);
      }}
    >
      <Stack gap="sm">
        {fields
          .filter((f) => !f.showIf || f.showIf(values))
          .map((f, i) => {
            const props = { name: f.name, label: f.label, value: values[f.name], onChange: change(f.name), 'data-autofocus': i === 0 || undefined };
            if (f.type === 'select') return <NativeSelect key={f.name} {...props} data={f.options.map(([value, label]) => ({ value, label }))} />;
            return <TextInput key={f.name} {...props} type={f.type ?? 'text'} required={f.required} placeholder={f.placeholder} inputMode={f.money ? 'decimal' : undefined} />;
          })}
        <Group justify="flex-end" gap="xs" mt="xs">
          <Button variant="default" onClick={() => done(null)}>
            Cancel
          </Button>
          <Button type="submit" data-submit>
            {submit}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export const askConfirm = (title, message, confirm) =>
  new Promise((resolve) =>
    openConfirm({
      title,
      children: <Text size="sm">{message}</Text>,
      labels: { confirm, cancel: 'Cancel' },
      confirmProps: { color: 'red', 'data-submit': true },
      onConfirm: () => resolve(true),
      onClose: () => resolve(false),
    }),
  );

// The layout every page shares: title and stats, a toolbar, then one table filling the window.
// `plain` leaves out the card around the content, for a page that lays out cards of its own.
export function Page({ crumb, title, subtitle, stats, tools, after, plain, children }) {
  const edges = useScrollEdges();
  return (
    <Stack gap="sm" className="page">
      <Group justify="space-between" align="flex-end" gap="sm" className="page-head">
        <div className="page-title">
          {crumb}
          {typeof title === 'string' ? (
            <Title order={1} size="h3">
              {title}
            </Title>
          ) : (
            title
          )}
          {subtitle ? (
            <Text size="xs" c="dimmed" data-subtitle>
              {subtitle}
            </Text>
          ) : null}
        </div>
        <Group gap="xs" wrap="nowrap" className="stats">
          {stats}
        </Group>
      </Group>
      <Group gap="xs">{tools}</Group>
      {after}
      {plain ? (
        <div ref={edges} className="table-wrap">
          {children}
        </div>
      ) : (
        <Paper ref={edges} withBorder radius="md" shadow="xs" className="table-wrap">
          {children}
        </Paper>
      )}
    </Stack>
  );
}

export const Stat = ({ label, value, main, ...data }) => (
  <Paper withBorder radius="md" px="sm" py={4} className="stat" data-main={main || undefined}>
    <Text size="xs" c="dimmed" tt="uppercase" fw={500} lh={1.4}>
      {label}
    </Text>
    {typeof value === 'string' ? (
      <Text fw={700} fz={main ? 'lg' : 'md'} lh={1.3} className="tabular" {...data}>
        {value}
      </Text>
    ) : (
      value
    )}
  </Paper>
);

// A grid cell's text field. Focusing it selects its text, as every field does (main.jsx).
export const CellInput = ({ inputClass = '', ...props }) => <Input variant="unstyled" classNames={{ input: `cell ${inputClass}` }} {...props} />;

// A text cell that saves when it loses focus or on Enter. Escape puts back the saved value. What
// the owner is typing survives reloads; a saved value that changed on disk shows when they're not.
export function EditCell({ value, onCommit, tooltip, inputClass = '', ...props }) {
  const [draft, setDraft] = useState(null);
  const text = String(value ?? '');
  const commit = async () => {
    if (draft == null) return;
    if (draft !== text) await onCommit(draft);
    setDraft(null);
  };
  const input = (
    <CellInput
      inputClass={inputClass}
      value={draft ?? text}
      data-dirty={draft != null && draft !== text ? true : undefined}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      {...props}
    />
  );
  if (tooltip === undefined) return input;
  return (
    <Tooltip label={tooltip} disabled={!tooltip} multiline maw={320} openDelay={400} withinPortal>
      {input}
    </Tooltip>
  );
}
