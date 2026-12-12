// Every dialog in the app comes from here, so they share two widths: a page dialog, wide enough for
// its content to flow, and a form dialog for a short task. On a phone each is a sheet from the bottom
// that the owner pulls down by its header to close. test/dialogs.test.mjs keeps other files from
// opening Mantine's Modal or Drawer themselves.
import { Box, Drawer, Group, Modal, ThemeIcon } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconTrash } from '@tabler/icons-react';
import { isValidElement } from 'react';
import { isPhone, usePhone } from './ui.jsx';

export const PAGE_WIDTH = 1100;
export const FORM_WIDTH = 440;

// Modal props for a dialog of `kind` 'page' or 'form'. `styles` adds to the shared ones. Long words,
// such as a URL, wrap instead of making the dialog scroll sideways.
function dialogProps(kind, phone, styles = {}) {
  const page = kind === 'page';
  const shared = {
    ...styles,
    title: { fontWeight: 700, ...(page && { fontSize: 'var(--mantine-font-size-lg)' }), ...styles.title },
    body: { overflowWrap: 'anywhere', ...styles.body },
  };
  if (!phone) return { size: page ? PAGE_WIDTH : FORM_WIDTH, styles: shared };
  return {
    size: '100%',
    transitionProps: { transition: 'slide-up' },
    classNames: { header: 'sheet-header' },
    styles: {
      ...shared,
      inner: { alignItems: 'flex-end', padding: 0, ...shared.inner },
      content: {
        flex: '0 0 100%',
        maxWidth: '100%',
        maxHeight: '92dvh',
        ...(page && { height: '92dvh' }),
        borderRadius: 'var(--mantine-radius-lg) var(--mantine-radius-lg) 0 0',
        paddingBottom: 'env(safe-area-inset-bottom)',
        ...shared.content,
      },
    },
  };
}

// Every dialog's title has an icon beside it: a Tabler icon component, tinted `color` (blue when
// missing), or an element of the same size to put in its place, such as a back button.
const titled = (Icon, color, title) => (
  <Group gap="sm" wrap="nowrap" w="100%">
    {isValidElement(Icon) ? (
      Icon
    ) : (
      <ThemeIcon variant="light" color={color} size="lg" radius="md">
        <Icon size={20} />
      </ThemeIcon>
    )}
    {title}
  </Group>
);

// The same title for a popup tied to a spot on the page, such as a price's form.
export const PopupTitle = ({ icon, color, children }) => (
  <Box mb="sm" fw={700}>
    {titled(icon, color, children)}
  </Box>
);

export function Dialog({ kind = 'form', icon, color, title, styles, ...props }) {
  const phone = usePhone();
  return <Modal {...dialogProps(kind, phone, styles)} title={titled(icon, color, title)} {...props} />;
}

// The same dialog through Mantine's modals manager, for code outside React.
export const openDialog = (kind, { icon, color, title, styles, ...props }) => modals.open({ ...dialogProps(kind, isPhone(), styles), title: titled(icon, color, title), ...props });

// Asking before something is deleted or removed, so it has a red bin.
export const openConfirm = ({ title, ...props }) => modals.openConfirmModal({ ...dialogProps('form', isPhone()), title: titled(IconTrash, 'red', title), ...props });

// A panel beside the page on a wide screen, so the grid stays in view; a page sheet on a phone.
export function SidePanel({ icon, title, ...props }) {
  const phone = usePhone();
  return phone ? <Dialog kind="page" icon={icon} title={title} {...props} /> : <Drawer position="right" size="md" title={titled(icon, undefined, title)} styles={{ title: { fontWeight: 700, fontSize: 'var(--mantine-font-size-lg)' } }} {...props} />;
}

// Dragging a sheet's header moves the sheet with the finger. Let go past a quarter of its height, or
// with a quick flick, and it closes through its own close button, so its onClose runs as usual.
document.addEventListener('pointerdown', (down) => {
  const header = down.target.closest?.('.sheet-header');
  if (!header || down.target.closest('button, a, input, textarea, select')) return;
  const sheet = header.closest('.mantine-Modal-content');
  let dy = 0;
  header.setPointerCapture(down.pointerId);
  sheet.style.transition = 'none';
  const move = (e) => {
    dy = Math.max(0, e.clientY - down.clientY);
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = (e) => {
    header.removeEventListener('pointermove', move);
    header.removeEventListener('pointerup', end);
    header.removeEventListener('pointercancel', end);
    sheet.style.transition = '';
    const flick = dy > 30 && dy / (e.timeStamp - down.timeStamp) > 0.5;
    if (e.type === 'pointerup' && (dy > sheet.offsetHeight / 4 || flick)) header.querySelector('.mantine-Modal-close')?.click();
    else sheet.style.transform = '';
  };
  header.addEventListener('pointermove', move);
  header.addEventListener('pointerup', end);
  header.addEventListener('pointercancel', end);
});

// On a touch screen, a tap outside an open menu or popup only closes it: the click that follows is
// dropped, so the row or button under the finger doesn't act too. A tap on the menu's own button
// still toggles it.
document.addEventListener(
  'pointerdown',
  (down) => {
    if (down.pointerType !== 'touch') return;
    const open = [...document.querySelectorAll('.mantine-Menu-dropdown, .mantine-Popover-dropdown')].filter((d) => d.getClientRects().length);
    if (!open.length || open.some((d) => d.contains(down.target) || (d.id && down.target.closest?.(`[aria-controls="${d.id}"]`)))) return;
    const drop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('click', drop, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', drop, true), 700);
  },
  true,
);
