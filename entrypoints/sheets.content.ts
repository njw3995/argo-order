import { blocks, parseCsv } from '@/src/csv';
import { LAYOUT } from '@/src/model';

type Rect = { x: number; y: number; w: number; h: number };
type Cart = ReturnType<typeof blocks>[number] & { grid: string[][]; latest: string; note: string; mine: boolean; at?: number; end?: number; rect?: Rect; boxes: HTMLElement[]; chip: HTMLElement };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const a1 = (row: number, col: number) => {
  let name = '';
  for (let n = col + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name + (row + 1);
};
const press = (el: Element, key: string, keyCode: number) => {
  for (const type of ['keydown', 'keypress', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true }));
};
const el = (tag: string, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const bar = (axis: 'x' | 'y') => document.querySelector<HTMLElement>(`.native-scrollbar-${axis}`);
const scroll = () => ({ x: bar('x')?.scrollLeft ?? 0, y: bar('y')?.scrollTop ?? 0 });
const state = (c: Cart) => (c.latest === '' ? 'gone' : c.latest !== c.text ? 'stale' : c.text.startsWith('Frozen') ? 'frozen' : 'live');
const LABEL = { gone: 'Link deleted', stale: 'Updates available', frozen: 'Frozen', live: 'Live' };

const px = (n: number) => `${n}px`;
const edge = (axis: 'x' | 'y', side: 'left' | 'top', or: number) => bar(axis)?.getBoundingClientRect()[side] ?? or;
const busy = () => (document.querySelector('.input-box')?.getBoundingClientRect().top ?? -1) > 0;
const shape = () => [bar('x')?.scrollWidth, bar('y')?.scrollHeight, edge('x', 'left', 0), edge('y', 'top', 0)].join();

const CSS = `
:host { all: initial; }
div { position: fixed; pointer-events: none; z-index: 1000; }
.pane { overflow: hidden; }
.chips { overflow: hidden; font: 500 12px/1 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif; }
.live { --c: #22a565; } .frozen { --c: #4f6bff; } .stale { --c: #f0a500; } .gone { --c: #e5484d; }
.box { position: absolute; box-sizing: border-box; border: 2px solid var(--c); border-radius: 3px; }
.chip { position: absolute; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 10px; border-radius: 9px; white-space: nowrap; color: #f7f8fb; background: #111620; border: 1px solid #252d3b; box-shadow: 0 6px 18px rgb(0 0 0 / 0.25); pointer-events: auto; cursor: pointer; }
.chip[hidden] { display: none; }
.chip b { font-weight: 650; color: #8295ff; }
.toggle:hover { text-decoration: underline; }
i { width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
button { height: 20px; margin-right: -4px; padding: 0 8px; border: 0; border-radius: 6px; font: inherit; color: #fff; background: #2c45c3; cursor: pointer; }
button:disabled { opacity: 0.6; cursor: default; }
.cut { display: grid; place-items: center; width: 20px; padding: 0; color: inherit; background: none; opacity: 0.6; }
.cut:hover { opacity: 1; }
@media (prefers-color-scheme: light) {
  .chip { color: #1b1f2a; background: #fff; border-color: #e1e5ef; }
  .chip b { color: #2c45c3; }
}`;

export default defineContentScript({
  matches: ['https://docs.google.com/spreadsheets/d/*', 'https://docs.google.com/spreadsheets/u/*/d/*'],
  main() {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    const panes = [0, 1, 2, 3].map(() => el('div', '', 'pane'));
    const chips = el('div', '', 'chips');
    let carts: Cart[] = [];
    let seen = '';
    let origin: { x: number; y: number } | undefined;
    let tries = 0;
    let timer = 0;
    let later = 0;
    let working = false;
    let runs = 0;
    const fresh = new Map<string, { latest: string; until: number }>();
    const spot = (c: Cart) => [c.id, c.row, c.col].join();

    const place = () => {
      const s = scroll();
      const fx = edge('x', 'left', 0);
      const fy = edge('y', 'top', 0);
      const W = edge('y', 'left', innerWidth);
      const H = edge('x', 'top', innerHeight);
      panes.forEach((pane, i) => Object.assign(pane.style, { left: px(i & 1 ? fx : 0), top: px(i & 2 ? fy : 0), width: px(i & 1 ? W - fx : fx), height: px(i & 2 ? H - fy : fy) }));
      const ox = origin?.x ?? fx;
      const oy = origin?.y ?? fy;
      Object.assign(chips.style, { left: px(ox), top: px(oy), width: px(W - ox), height: px(H - oy) });
      for (const c of carts) {
        const r = c.rect;
        c.boxes.forEach((box, i) => {
          box.hidden = !r;
          if (r) Object.assign(box.style, { left: px(r.x - (i & 1 ? s.x + fx : 0)), top: px(r.y - (i & 2 ? s.y + fy : 0)), width: px(r.w), height: px(r.h) });
        });
        c.chip.hidden = !r;
        if (r) Object.assign(c.chip.style, { left: px((r.x < fx ? r.x : r.x - s.x) - ox), top: px((r.y + r.h > fy ? r.y + r.h - s.y : r.y + r.h) + 4 - oy) });
      }
    };

    const act = (b: HTMLButtonElement, fn: () => unknown) => {
      b.onclick = (e) => {
        e.stopPropagation();
        if (working) return;
        b.disabled = true;
        fn();
      };
    };

    const render = () => {
      if (!carts.length) return host.remove();
      for (const c of carts) {
        const s = state(c);
        for (const box of c.boxes) box.className = `box ${s}`;
        c.chip.className = `chip ${s}`;
        c.chip.title = c.text.replace(/ \S+$/, '');
        const label = el('span', c.note || LABEL[s]);
        c.chip.replaceChildren(el('b', 'Argo'), el('i'), label);
        c.chip.onclick = () => window.open(`https://${c.text.match(/\S+$/)![0]}`);
        if (c.mine && !c.note && (s === 'live' || s === 'frozen')) {
          label.className = 'toggle';
          label.title = s === 'live' ? 'Click to freeze this link' : 'Click to unfreeze this link';
          label.onclick = async (e) => {
            e.stopPropagation();
            c.note = s === 'live' ? 'Freezing…' : 'Unfreezing…';
            render();
            if (await browser.runtime.sendMessage({ type: 'freeze', id: c.id }).catch(() => false)) return;
            c.note = 'Could not change the link';
            render();
          };
        }
        if (!c.note && c.grid[c.row]?.[c.col] === c.text) {
          const cut = el('button', '', 'cut') as HTMLButtonElement;
          cut.title = 'Detach: keep these rows as plain values that never change';
          cut.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><path d="M8 12h4"/><path d="M2 2l20 20"/></svg>';
          act(cut, () => detach(c));
          c.chip.append(cut);
        }
        if (s === 'stale' && !c.note) {
          const button = el('button', 'Reload') as HTMLButtonElement;
          act(button, () => reload(c));
          c.chip.append(button);
        }
      }
      panes.forEach((pane, i) => pane.replaceChildren(...carts.map((c) => c.boxes[i]!)));
      chips.replaceChildren(...carts.map((c) => c.chip));
      root.replaceChildren(el('style', CSS), ...panes, chips);
      if (!host.isConnected) document.body.append(host);
      place();
    };

    const name = () => document.querySelector<HTMLInputElement>('#t-name-box');
    const input = () => document.querySelector<HTMLElement>('#t-formula-bar-input .cell-input');
    const typed = () => input()?.textContent?.replace('\ufeff', '') ?? '';
    const gid = () => new URLSearchParams(location.hash.slice(1)).get('gid') ?? '0';
    let home: string | undefined;
    const stay = () => {
      if (home !== undefined && home !== gid()) throw new Error('Another tab was opened');
    };
    const finish = () => {
      const moved = home !== gid();
      home = undefined;
      working = false;
      if (moved) void check();
      return moved;
    };
    const go = (ref: string) => {
      stay();
      const box = name()!;
      box.focus();
      box.value = ref;
      press(box, 'Enter', 13);
    };
    const jump = (x: number, y: number) => {
      if (bar('x')) bar('x')!.scrollLeft = x;
      if (bar('y')) bar('y')!.scrollTop = y;
    };
    const selection = () => {
      const all = [...document.querySelectorAll('.selection')].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
      const x = Math.min(...all.map((r) => r.x));
      const y = Math.min(...all.map((r) => r.y));
      return all.length ? { x, y, w: Math.max(...all.map((r) => r.right)) - x, h: Math.max(...all.map((r) => r.bottom)) - y } : undefined;
    };

    function locate(c: Cart) {
      const rows = [...c.grid.keys()].slice(c.at ?? c.top, c.row - 1);
      for (const at of rows.sort((a, b) => Number(!c.grid[a]![c.col]) - Number(!c.grid[b]![c.col]))) {
        go(a1(at, c.col));
        const text = typed();
        if (!text.includes(`/c/${c.id}.csv`)) continue;
        c.at = at;
        c.end = c.col + (text.match(/[?&]c=/g)?.length ?? LAYOUT.length) - 1;
        return text;
      }
    }

    function measure() {
      const back = name()?.value;
      if (!back) return;
      clearTimeout(later);
      if (busy()) return void (later = window.setTimeout(measure, 1500));
      const was = scroll();
      const corner = (ref: string) => {
        go(ref);
        const [r, s] = [selection(), scroll()];
        const dx = r && r.x >= edge('x', 'left', 0) ? s.x : 0;
        const dy = r && r.y >= edge('y', 'top', 0) ? s.y : 0;
        return r && { x: r.x + dx, y: r.y + dy, right: r.x + r.w + dx, bottom: r.y + r.h + dy };
      };
      origin ??= corner('A1:A2');
      for (const c of carts.filter((c) => !c.rect)) {
        locate(c);
        const [top, end] = [c.at ?? c.top, c.end ?? c.right];
        const [a, b] = [corner(`${a1(top, c.col)}:${a1(top + 1, c.col)}`), corner(`${a1(c.row - 1, end)}:${a1(c.row, end)}`)];
        if (a && b) c.rect = { x: a.x, y: a.y, w: b.right - a.x, h: b.bottom - a.y };
      }
      go(back);
      jump(was.x, was.y);
      seen = shape();
      place();
    }

    let watched = false;
    let remote = 0;
    let last = 0;
    const watch = () => {
      const bar = document.querySelector('#t-formula-bar-progress-bar-inner');
      if (watched || !bar) return;
      watched = true;
      new MutationObserver(() => {
        if (!carts.length) return;
        clearTimeout(remote);
        remote = window.setTimeout(() => ((last = Date.now()), void check()), Math.max(1500, last + 10000 - Date.now()));
      }).observe(bar, { attributes: true });
    };

    const hinted = () => carts.length > 0 || !!input()?.textContent?.includes('IMPORTDATA(');

    async function check() {
      watch();
      if (working) return;
      await sweep();
      const run = ++runs;
      const res = await fetch(`${location.pathname.match(/.*\/d\/[^/]+/)![0]}/export?format=csv&gid=${gid()}`).catch(() => null);
      if (!res?.ok) return;
      const old = carts;
      const text = await res.text();
      const grid = text.includes('/c/') ? parseCsv(text) : [];
      const { shares = {} } = (await browser.storage.local.get('shares')) as { shares?: Record<string, { id: string }> };
      const owned = Object.values(shares).map((s) => s.id);
      const next = await Promise.all(
        blocks(grid).map(async (b) => {
          const same = old.find((c) => [c.id, c.row, c.col, c.top, c.right].join() === [b.id, b.row, b.col, b.top, b.right].join());
          const latest = (await browser.runtime.sendMessage({ type: 'status', id: b.id }).catch(() => undefined)) ?? b.text;
          const f = fresh.get([b.id, b.row, b.col].join());
          const text = f?.latest === latest && Date.now() < f!.until ? latest : b.text;
          return { grid, boxes: panes.map(() => el('div')), chip: el('div'), note: '', at: same?.at, end: same?.end, rect: same?.rect, ...b, text, latest, mine: owned.includes(b.id) };
        }),
      );
      if (working || run !== runs) return;
      carts = next;
      render();
      if (carts.some((c) => !c.rect)) measure();
      if ((carts.length ? carts.some((c) => !c.rect) : hinted()) && tries++ < 5) setTimeout(() => void check(), 3000);
    }

    const settle = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!carts.length || shape() === seen) return;
        origin = undefined;
        for (const c of carts) c.rect = undefined;
        void check();
      }, 600);
    };

    async function put(ref: string, text: string) {
      go(ref);
      const cell = input()!;
      const r = cell.getBoundingClientRect();
      for (const type of ['mousedown', 'mouseup', 'click']) cell.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + r.height / 2 }));
      cell.focus();
      await sleep(150);
      stay();
      if (document.activeElement !== cell) {
        if (name()?.value === ref) press(cell, 'Escape', 27);
        throw new Error('Another cell was clicked');
      }
      document.execCommand('selectAll');
      document.execCommand(text ? 'insertText' : 'delete', false, text);
      await sleep(150);
      const done = typed() === text;
      press(cell, 'Enter', 13);
      return done;
    }

    let spare: { gid: string; ref: string } | undefined;
    async function sweep() {
      const s = spare;
      const back = name()?.value;
      if (!s || !back || s.gid !== gid() || busy()) return;
      spare = undefined;
      const was = scroll();
      try {
        go(s.ref);
        if (typed().startsWith('=IF(ROWS(') && typed().includes('/c/')) await put(s.ref, '');
        go(back);
        jump(was.x, was.y);
      } catch {
        spare = s;
      }
    }

    async function reload(c: Cart) {
      let back = name()?.value;
      const was = scroll();
      const hold = () => (scroll().x === was.x && scroll().y === was.y) || jump(was.x, was.y);
      const rest = () => (back && go(back), jump(was.x, was.y));
      const idle = async () => {
        while (busy()) await sleep(500);
      };
      working = true;
      home = gid();
      document.addEventListener('scroll', hold, true);
      let done = false;
      try {
        const old = back && !busy() && input() && locate(c);
        rest();
        if (!old) throw new Error('No formula found');
        c.note = 'Updating…';
        render();
        const next = /[?&]r=\d+/.test(old) ? old.replace(/([?&]r=)(\d+)/, (_, a, n) => a + (Number(n) + 1)) : old.replace(/\.csv(\?[^"]*)?"/, (_, q = '') => `.csv${q ? `${q}&` : '?'}r=1"`);
        const rows: number | undefined = (await browser.runtime.sendMessage({ type: 'rows', url: next.match(/"(.*)"/)?.[1] }).catch(() => undefined))?.length;
        const under = Math.max(c.row, c.at! + (rows ?? 0) - 1) + 1;
        const cells = [a1(under, c.col), a1(under, c.col + 1)] as const;
        await idle();
        const free = !!rows && cells.every((ref) => (go(ref), !typed()));
        if (free) {
          spare = { gid: home, ref: cells[0] };
          await put(cells[0], `=IF(ROWS(${next.slice(1)}),{""," "})`);
          rest();
          for (let i = 0, ready = false; i < 24 && !ready; i++) {
            await sleep(200);
            if (busy()) continue;
            back = name()!.value;
            go(cells[1]);
            ready = typed() === ' ';
            rest();
          }
        }
        await idle();
        back = name()!.value;
        done = await put(a1(c.at!, c.col), next);
        rest();
      } catch {}
      await sweep();
      document.removeEventListener('scroll', hold, true);
      if (home !== gid()) return void finish();
      c.note = done ? '' : 'Could not update this sheet';
      if (done) fresh.set(spot(c), { latest: (c.text = c.latest), until: Date.now() + 12000 });
      render();
      if (done) await sleep(2000);
      if (finish() || !done) return;
      await check();
      setTimeout(() => void check(), 10000);
    }

    async function detach(c: Cart) {
      const back = name()?.value;
      const was = scroll();
      const hold = () => (scroll().x === was.x && scroll().y === was.y) || jump(was.x, was.y);
      working = true;
      home = gid();
      document.addEventListener('scroll', hold, true);
      const there = back && !busy() && input() && locate(c) && (go(a1(c.row, c.col)), typed() === c.text);
      const rows = there ? c.grid.slice(c.at!, c.row - 1).map((r) => r.slice(c.col, c.end! + 1)) : [];
      const lines = rows.map((r) => r.map((v) => (/^-?\$?\d[\d,]*(\.\d+)?$/.test(v) ? v.replace(/[$,]/g, '') : `"${v.replaceAll('"', '""')}"`)).join(','));
      const chunks: string[][] = [[]];
      let size = 0;
      for (const line of lines) {
        if (size + line.length > 40000 && chunks.at(-1)!.length) (chunks.push([]), (size = 0));
        chunks.at(-1)!.push(line);
        size += line.length + 1;
      }
      let done = lines.length > 0 && !busy();
      let row = c.at!;
      try {
        for (const chunk of chunks) {
          done &&= await put(a1(row, c.col), `={${chunk.join(';')}}`);
          row += chunk.length;
        }
        if (back) go(back);
        jump(was.x, was.y);
      } catch {
        done = false;
      }
      document.removeEventListener('scroll', hold, true);
      if (finish()) return;
      runs++;
      if (!done) c.note = 'Could not detach this table';
      else carts = carts.filter((x) => x !== c);
      render();
    }

    void check();
    browser.runtime.onMessage.addListener((msg: { type: string }) => {
      if (msg.type !== 'reload') return;
      void check().then(async () => {
        for (let c; !working && (c = carts.find((c) => state(c) === 'stale' && !c.note)); ) await reload(c);
      });
      return Promise.resolve(true);
    });
    browser.storage.onChanged.addListener((changes) => void ((changes.pushedAt || changes.shares) && hinted() && check()));
    addEventListener('hashchange', () => ((origin = undefined), (carts = []), (tries = 0), render(), void check()));
    addEventListener('mouseup', settle, true);
    addEventListener('keyup', settle, true);
    let edited = 0;
    const soon = (hit: boolean) => {
      if (!hit) return;
      clearTimeout(edited);
      edited = window.setTimeout(() => hinted() && ((tries = 0), void check()), 1500);
    };
    addEventListener('keyup', (e) => soon(!busy() && (e.ctrlKey || e.metaKey ? 'zyxv'.includes(e.key) : ['Delete', 'Backspace'].includes(e.key))), true);
    addEventListener('mouseup', (e) => soon(!!(e.target as Element).closest?.('.goog-menuitem')), true);
    addEventListener('resize', place);
    addEventListener('focus', () => void (hinted() && check()));
    document.addEventListener('scroll', place, true);
    setInterval(() => document.hidden || !hinted() || void check(), 60000);
  },
});
