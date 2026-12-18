import { itemCount } from '@/src/model';
import { SHARE } from '@/src/share';

const ask = ({ name, count }: DOMStringMap, had: number) =>
  new Promise<string>((done) => {
    const dialog = document.querySelector<HTMLDialogElement>('#ask')!;
    for (const [part, text] of Object.entries({ store: name!, had: itemCount(had), sending: count! })) dialog.querySelectorAll(`.${part}`).forEach((e) => (e.textContent = text));
    const end = (choice: string) => (dialog.close(), done(choice));
    dialog.oncancel = () => end('cancel');
    dialog.onclick = (e) => {
      const button = (e.target as Element).closest('button');
      if (e.isTrusted && (button || e.target === dialog)) end(button?.value ?? 'cancel');
    };
    dialog.showModal();
  });

export default defineContentScript({
  matches: [`${new URL(SHARE).protocol}//${new URL(SHARE).hostname}/c/*`],
  runAt: 'document_start',
  main() {
    document.documentElement.dataset.argo = '';
    document.addEventListener('click', async (e) => {
      const button = (e.target as Element).closest<HTMLButtonElement>('#argo-add, #argo-import, button[data-vendor]');
      if (!e.isTrusted || !button || button.disabled) return;
      if (!browser.runtime?.id) return void (button.textContent = 'Refresh this page and try again');
      const show = () => browser.storage.local.set({ panel: { open: 'full', by: 'share' } });
      if (button.dataset.done) return void show();
      button.disabled = true;
      if (button.dataset.vendor) {
        button.textContent = 'Sending…';
        const send = (more?: { tab: number; choice: string }) => browser.runtime.sendMessage({ type: 'sendShared', link: location.href, id: button.dataset.vendor, ...more }).catch(String);
        let failed: string[] | string | { tab: number; count: number } = (await send()) ?? 'No answer from Argo Order';
        if (typeof failed === 'object' && 'count' in failed) failed = ((await send({ tab: failed.tab, choice: await ask(button.dataset, failed.count) })) ?? []) as string[] | string;
        button.textContent = typeof failed === 'string' ? 'Could not send, try again' : failed.length ? `Could not add ${failed.length}` : 'Send to cart';
        const head = button.closest('h2')!;
        if (head.nextElementSibling?.matches('.missed')) head.nextElementSibling.remove();
        if (failed.length) head.after(Object.assign(document.createElement('p'), { className: 'missed', textContent: [failed].flat().join('\n') }));
        return void (button.disabled = false);
      }
      const ok = await browser.runtime.sendMessage({ type: 'import', link: location.href, done: button.id === 'argo-import' }).catch(() => false);
      button.textContent = ok ? 'Added to Argo Order' : 'Could not add, try again';
      button.disabled = false;
      if (ok) void ((button.dataset.done = '1'), show());
    });
  },
});
