import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { addItems, defaultFilters, dropCart, formatOf, formatsOf, isFiltered, itemCount, money, newCart, total, units, type State } from '@/src/model';
import { exportCarts } from '@/src/files';
import { loadState, openOrder, updateState } from '@/src/store';
import '../panel/style.css';

type Dock = { side: 'left' | 'right'; y: number };

function Settings() {
  const [state, setState] = useState<State>();
  const [settings, setSettings] = useState<{ bubble?: boolean }>({});
  const [dock, setDock] = useState<Dock>({ side: 'right', y: 0.42 });
  const [picked, setPicked] = useState<string[]>([]);
  const [sure, setSure] = useState(false);
  const [keys, setKeys] = useState<{ name?: string; description?: string; shortcut?: string }[]>([]);

  useEffect(() => {
    const load = () => {
      loadState().then(setState);
      browser.storage.local.get(['settings', 'dock']).then((saved) => {
        setSettings((saved.settings as { bubble?: boolean } | undefined) ?? {});
        if (saved.dock) setDock(saved.dock as Dock);
      });
    };
    load();
    browser.commands.getAll().then(setKeys);
    browser.storage.onChanged.addListener(load);
    return () => browser.storage.onChanged.removeListener(load);
  }, []);

  if (!state) return null;
  const view = state.view ?? 'compact';
  const marks = state.rejects?.length ?? 0;
  const learned = Object.keys(state.learned ?? {}).length;
  const filtered = isFiltered(state.filters);
  const chosen = state.carts.filter((c) => picked.includes(c.id));
  const pick = (ids: string[]) => (setPicked(ids), setSure(false));
  const merge = () => {
    const merged = chosen.reduce((c, x) => addItems(c, x.items.map((i) => ({ ...i, id: crypto.randomUUID() }))), newCart(`${chosen[0]!.name} (merged)`));
    void updateState((s) => ({ ...s, carts: [...s.carts, merged], activeId: merged.id }));
    pick([merged.id]);
  };
  const remove = () => {
    if (!sure) return setSure(true);
    void updateState((s) => {
      const next = chosen.reduce((t, c) => dropCart(t, c.id), s);
      return { ...next, activeId: next.carts.some((c) => c.id === s.activeId) ? s.activeId : next.carts[0]!.id };
    });
    pick([]);
  };

  return (
    <>
      <header className="top">
        <h1><span>Argo</span> Order</h1>
        <button className="small" onClick={() => void browser.runtime.sendMessage({ type: 'here' }).then(close)}>Open here</button>
        <button className="primary small" onClick={() => void openOrder().then(close)}>Open my order</button>
      </header>

      <section className="setting-group">
        <h2>Carts</h2>
        <div className="cart-list">
          {state.carts.map((c) => (
            <div className="setting cart-pick" key={c.id}>
              <input type="checkbox" aria-label={`Select ${c.name}`} checked={picked.includes(c.id)} onChange={() => pick(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id])} />
              <span>
                <input className="cart-title" aria-label="Cart name" defaultValue={c.name} key={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && updateState((s) => ({ ...s, carts: s.carts.map((x) => (x.id === c.id ? { ...x, name: e.target.value.trim() } : x)) }))} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                <span className="muted">{itemCount(units(c.items))} · {money(total(c.items))}{c.id === state.activeId ? ' · Open now' : ''}</span>
              </span>
              <button className="small" onClick={() => void updateState((s) => ({ ...s, activeId: c.id })).then(openOrder).then(close)}>Open</button>
            </div>
          ))}
        </div>
        <div className="setting cart-acts">
          <button className="small" onClick={() => pick(chosen.length === state.carts.length ? [] : state.carts.map((c) => c.id))}>{chosen.length === state.carts.length ? 'None' : 'All'}</button>
          <button className="small" disabled={chosen.length < 2} onClick={merge}>Merge</button>
          <button className="small" disabled={!chosen.length} onClick={() => void exportCarts(chosen, formatOf(state))}>Download</button>
          <button className="small danger" disabled={!chosen.length} onClick={remove}>{sure ? `Delete ${chosen.length}?` : 'Delete'}</button>
        </div>
      </section>

      <section className="setting-group">
        <h2>Bubble</h2>
        <label className="setting">
          <span>
            <b>Show the bubble on vendor sites</b>
            <span className="muted">The Argo button on the edge of WCP and other supported stores</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={settings.bubble !== false} onChange={(e) => browser.storage.local.set({ settings: { ...settings, bubble: e.target.checked } })} />
        </label>
        <div className="setting">
          <span><b>Side of the screen</b></span>
          <div className="segmented" role="radiogroup" aria-label="Bubble side">
            {(['left', 'right'] as const).map((side) => (
              <button key={side} role="radio" aria-checked={dock.side === side} onClick={() => browser.storage.local.set({ dock: { ...dock, side } })}>
                {side === 'left' ? 'Left' : 'Right'}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="setting-group">
        <h2>Argo Order panel</h2>
        <div className="setting">
          <span>
            <b>Layout</b>
            <span className="muted">Detailed adds pictures, subteams, priority and notes</span>
          </span>
          <div className="segmented" role="radiogroup" aria-label="Parts layout">
            {(['compact', 'detailed'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={view === v} onClick={() => updateState((s) => ({ ...s, view: v }))}>
                {v === 'compact' ? 'Compact' : 'Detailed'}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="setting-group">
        <h2>Quick Cart</h2>
        <div className="setting">
          <span><b>Layout</b></span>
          <div className="segmented" role="radiogroup" aria-label="Quick Cart layout">
            {(['compact', 'detailed'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={(state.quickView ?? 'compact') === v} onClick={() => updateState((s) => ({ ...s, quickView: v }))}>
                {v === 'compact' ? 'Compact' : 'Detailed'}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="setting-group">
        <h2>Totals</h2>
        <label className="setting">
          <span>
            <b>Leave out-of-stock parts out of totals</b>
            <span className="muted">Backordered parts still count, since you can order them</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={!!state.skipOut} onChange={({ target: { checked: skipOut } }) => updateState((s) => ({ ...s, skipOut }))} />
        </label>
      </section>

      <section className="setting-group">
        <h2>Import and export</h2>
        <label className="setting">
          <span>
            <b>Export template</b>
            <span className="muted">The columns every export uses. Edit them from Export in your order.</span>
          </span>
          <select className="tag-select" value={formatOf(state).id} onChange={({ target: { value: formatId } }) => updateState((s) => ({ ...s, formatId }))}>
            {formatsOf(state).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="setting">
          <span>
            <b>A sheet for each vendor in Excel files</b>
            <span className="muted">Next to the sheet with every part</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={state.perVendor !== false} onChange={({ target: { checked: perVendor } }) => updateState((s) => ({ ...s, perVendor }))} />
        </label>
        <div className="setting">
          <span>
            <b>Remembered import columns</b>
            <span className="muted">{learned ? `${learned} ${learned === 1 ? 'header' : 'headers'} you matched by hand` : 'None yet'}</span>
          </span>
          <button className="small" disabled={!learned} onClick={() => updateState((s) => ({ ...s, learned: {} }))}>Clear</button>
        </div>
      </section>

      <section className="setting-group">
        <h2>Shortcuts</h2>
        {keys.filter((k) => k.description).map((k) => (
          <div className="setting" key={k.name}>
            <span><b>{k.description}</b></span>
            <span className="muted">{k.shortcut || 'Not set'}</span>
          </div>
        ))}
        <div className="setting">
          <span><span className="muted">Keys are set on Chrome’s shortcuts page</span></span>
          <button className="small" onClick={() => browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Change</button>
        </div>
      </section>

      <section className="setting-group">
        <h2>Alternatives</h2>
        <div className="setting">
          <span>
            <b>“Not a match” marks</b>
            <span className="muted">{marks ? `${marks} hidden ${marks === 1 ? 'result' : 'results'}` : 'Nothing hidden'}</span>
          </span>
          <button className="small" disabled={!marks} onClick={() => updateState((s) => ({ ...s, rejects: [] }))}>Clear</button>
        </div>
        <div className="setting">
          <span>
            <b>Search filters</b>
            <span className="muted">{filtered ? 'Custom vendors or filters are on' : 'Default'}</span>
          </span>
          <button className="small" disabled={!filtered} onClick={() => updateState((s) => ({ ...s, filters: defaultFilters }))}>Reset</button>
        </div>
      </section>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Settings />);
