import { useEffect, useMemo, useRef, useState } from 'react';
import { COLUMNS, formatOf, formatsOf, LAYOUT, moneyEach, table, type Cart, type Column, type Format, type Row, type State } from '@/src/model';
import { FIELDS, guess, headers, layoutFrom, readSheets, sheetItems, type Mapping, type Sheet } from '@/src/files';
import { fetchShared } from '@/src/share';
import { guessVendor, vendorName } from '@/src/vendors';

type Known = Record<string, string>;
type Dropped = { file?: File; text?: string };

function Dialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as Element).closest('select') && close();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  return (
    <div className="scrim" onClick={close}>
      <div className="dialog transfer" role="dialog" aria-labelledby="transfer-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="transfer-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Drop({ title, hint, take }: { title: string; hint: string; take: (d: Dropped) => unknown }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if ((e.target as Element).matches('input:not([type=checkbox], [type=file]), textarea')) return;
      const [file, text] = [e.clipboardData?.files[0], e.clipboardData?.getData('text')];
      if (file || text?.trim()) take(file ? { file } : { text });
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  });
  return (
    <label
      className={`drop${over ? ' over' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files[0]) take({ file: e.dataTransfer.files[0] });
      }}
    >
      <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,.ods" hidden onClick={(e) => (e.currentTarget.value = '')} onChange={(e) => e.target.files?.[0] && take({ file: e.target.files[0] })} />
      <b>{title}</b>
      <span className="muted">{hint}</span>
    </label>
  );
}

function Preview({ rows, head }: { rows: unknown[][]; head: boolean }) {
  return (
    <div className="preview">
      <table>
        <tbody>
          {rows.map((r, n) => (
            <tr key={n} className={head && !n ? 'head' : ''}>
              {r.map((c, i) => <td key={i}>{String(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const sheetsIn = async ({ file, text }: Dropped) => readSheets(file ? await file.arrayBuffer() : text!);

export function ColumnsDialog({ state, update, cart, known, close }: { state: State; update: (fn: (s: State) => State) => unknown; cart: Cart; known: Known; close: () => void }) {
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<number>();
  const formats = formatsOf(state);
  const format = formatOf(state);
  const save = (f: Format) => update((s) => ({ ...s, formatId: f.id, formats: formatsOf(s).map((x) => (x.id === f.id ? f : x)) }));
  const add = (name: string, cols = LAYOUT) => {
    const made = { id: crypto.randomUUID(), name, cols, header: true };
    return update((s) => ({ ...s, formatId: made.id, formats: [...formatsOf(s), made] }));
  };
  const setCols = (cols: Format['cols']) => save({ ...format, cols });
  const edit = (n: number, patch: Partial<Format['cols'][number]>) => setCols(format.cols.map((c, i) => (i === n ? { ...c, ...patch } : c)));
  const move = (from: number, to: number) => {
    const cols = [...format.cols];
    cols.splice(to, 0, ...cols.splice(from, 1));
    setCols(cols);
  };
  const match = async (d: Dropped) => {
    setError('');
    try {
      const sheet = (await sheetsIn(d)).map((s) => [s, Object.keys(guess(headers(s), known)).length] as const).sort((a, b) => b[1] - a[1])[0];
      const cells = sheet?.[0].grid[sheet[0].head] ?? [];
      const row = cells.slice(0, cells.findLastIndex(Boolean) + 1);
      if (!sheet?.[1]) throw new Error('No header row found. Use a sheet whose headers name things like SKU, Name or Qty.');
      await add(d.file?.name.replace(/\.\w+$/, '') ?? 'Pasted columns', layoutFrom(row, known));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog title="Export templates" close={close}>
      <p className="muted">A template sets the columns for every export: copy, CSV, Excel and Google Sheets.</p>
      <div className="template">
        <select className="tag-select" aria-label="Template" value={format.id} onChange={({ target: { value: formatId } }) => update((s) => ({ ...s, formatId }))}>
          {formats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button onClick={() => add('New template')}>New</button>
        <button disabled={formats.length < 2} onClick={() => update((s) => ({ ...s, formatId: undefined, formats: formatsOf(s).filter((f) => f.id !== format.id) }))}>Delete</button>
      </div>
      <Drop title="Match a spreadsheet you already have" hint="Choose or drop the file, or copy its header row and press Ctrl+V. A new template takes its columns." take={match} />
      {error && <p className="error">{error}</p>}

      <label className="edit-row">
        <span>Name</span>
        <input value={format.name} onChange={(e) => save({ ...format, name: e.target.value })} />
      </label>
      <fieldset className="cols">
        <legend>Columns</legend>
        {format.cols.map((c, n) => (
          <div
            className={`col${drag === n ? ' dragging' : ''}`}
            key={n}
            onDragOver={(e) => {
              if (drag == null) return;
              e.preventDefault();
              if (drag !== n) (move(drag, n), setDrag(n));
            }}
          >
            <button
              className="icon-only grip"
              draggable
              title="Drag to reorder, or press ↑ ↓"
              aria-label={`Reorder ${c.label || `column ${n + 1}`}`}
              onDragStart={(e) => (setDrag(n), e.dataTransfer.setDragImage(e.currentTarget.parentElement!, 14, 16))}
              onDragEnd={() => setDrag(undefined)}
              onKeyDown={(e) => {
                const to = n + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0);
                if (to === n || !format.cols[to]) return;
                e.preventDefault();
                move(n, to);
                e.currentTarget.closest('.cols')!.querySelectorAll<HTMLElement>('.grip')[to]!.focus();
              }}
            >
              <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="2.5" cy="2.5" r="1.3" /><circle cx="7.5" cy="2.5" r="1.3" /><circle cx="2.5" cy="7" r="1.3" /><circle cx="7.5" cy="7" r="1.3" /><circle cx="2.5" cy="11.5" r="1.3" /><circle cx="7.5" cy="11.5" r="1.3" /></svg>
            </button>
            <input value={c.label} placeholder="Header" aria-label={`Header ${n + 1}`} onChange={(e) => edit(n, { label: e.target.value })} />
            <select className="tag-select" aria-label={`Value for ${c.label || `column ${n + 1}`}`} value={c.key} onChange={(e) => edit(n, { key: e.target.value as Column | '' })}>
              <option value="">Blank</option>
              {LAYOUT.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
            <button className="icon-only" aria-label="Remove column" onClick={() => setCols(format.cols.filter((_, i) => i !== n))}>×</button>
          </div>
        ))}
        <button className="link add" onClick={() => setCols([...format.cols, LAYOUT.find((l) => !format.cols.some((c) => c.key === l.key)) ?? { key: '', label: '' }])}>Add a column</button>
      </fieldset>
      <label className="setting">
        <span>
          <b>Header row</b>
          <span className="muted">Turn off to paste under headers you already have</span>
        </span>
        <input type="checkbox" role="switch" className="switch" checked={format.header} onChange={(e) => save({ ...format, header: e.target.checked })} />
      </label>

      {!!format.cols.length && <Preview rows={table(cart.items.slice(0, 3), vendorName, format.cols, format.header)} head={format.header} />}
      <div className="row">
        <button className="primary" onClick={close}>Done</button>
      </div>
    </Dialog>
  );
}

type Source = { name: string; sheets?: Sheet[]; items?: Row[] };

export function ImportDialog({ carts, known, close, save }: {
  carts: Cart[];
  known: Known;
  close: () => void;
  save: (items: Row[], into: string, name: string, learned?: Known) => unknown;
}) {
  const [src, setSrc] = useState<Source>();
  const [error, setError] = useState('');
  const [on, setOn] = useState<string[]>([]);
  const [heads, setHeads] = useState<Record<string, number>>({});
  const [over, setOver] = useState<Record<string, Mapping>>({});
  const [more, setMore] = useState(false);
  const [into, setInto] = useState('');
  const [name, setName] = useState('');
  const seq = useRef(0);

  const take = async ({ file, text }: Dropped) => {
    const n = ++seq.current;
    setError('');
    try {
      const base = file?.name.replace(/\.\w+$/, '') ?? 'Pasted parts';
      const s: Source =
        text && /^https?:\/\/\S+$/.test(text.trim()) && !guessVendor('', text.trim())
          ? await fetchShared(text)
          : { name: base, sheets: await sheetsIn({ file, text }) };
      if (n !== seq.current) return;
      const best = s.sheets?.map((sh) => [sh.name, sheetItems(sh, guess(headers(sh), known)).length] as const).sort((a, b) => b[1] - a[1])[0];
      setSrc(s);
      setOn(best ? [best[0]] : []);
      setHeads({});
      setOver({});
      setMore(!!s.sheets && !best?.[1]);
      setName(s.name);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  };

  const sheets = (src?.sheets ?? []).filter((s) => on.includes(s.name)).map((s) => ({ ...s, head: heads[s.name] ?? s.head }));
  const mapOf = (s: Sheet): Mapping => ({ ...guess(headers(s), known), ...over[s.name] });
  const items = useMemo(() => src?.items ?? sheets.flatMap((s) => sheetItems(s, mapOf(s))), [src, on, heads, over]);
  const learned = Object.fromEntries(sheets.flatMap((s) => Object.entries(over[s.name] ?? {}).filter(([, h]) => h).map(([f, h]) => [h.toLowerCase(), f])));

  return (
    <Dialog title="Import parts" close={close}>
      <Drop
        title={src ? src.name : 'Choose a file'}
        hint={src ? 'Choose, drop or paste something else' : 'or drop it here, or press Ctrl+V to paste spreadsheet rows or a cart link'}
        take={take}
      />
      {error && <p className="error">{error}</p>}

      {(src?.sheets?.length ?? 0) > 1 && (
        <fieldset>
          <legend>Sheets</legend>
          {src!.sheets!.map((s) => (
            <label className="check" key={s.name}>
              <input type="checkbox" checked={on.includes(s.name)} onChange={(e) => setOn((o) => (e.target.checked ? [...o, s.name] : o.filter((x) => x !== s.name)))} />
              {s.name}
            </label>
          ))}
        </fieldset>
      )}

      {src && (
        <>
          <p className="muted">{items.length ? `${items.length} ${items.length === 1 ? 'part' : 'parts'} found` : 'No parts found yet. Check the header row and which column holds the SKU or name.'}</p>
          {!!items.length && <Preview head rows={[['SKU', 'Name', 'Qty', 'Vendor', 'Price'], ...items.slice(0, 3).map((i) => [i.sku, i.name, i.qty, vendorName(i.vendor), moneyEach(i.price)])]} />}
          {!!sheets.length && (
            <details className="more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
              <summary>Match columns</summary>
              {sheets.map((s) => (
                <fieldset className="map" key={s.name}>
                  {sheets.length > 1 && <legend>{s.name}</legend>}
                  <label className="edit-row head-row">
                    <span>Header row</span>
                    <input type="number" min={1} max={s.grid.length} value={s.head + 1} onChange={(e) => setHeads((h) => ({ ...h, [s.name]: Math.min(s.grid.length, Math.max(1, Number(e.target.value) || 1)) - 1 }))} />
                  </label>
                  {FIELDS.map((f) => (
                    <label key={f}>
                      {COLUMNS[f]}
                      <select className="tag-select" value={mapOf(s)[f] ?? ''} onChange={(e) => setOver((o) => ({ ...o, [s.name]: { ...o[s.name], [f]: e.target.value } }))}>
                        <option value="">Not used</option>
                        {[...new Set(headers(s))].map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                  ))}
                </fieldset>
              ))}
              <p className="muted">Changes here are remembered for next time.</p>
            </details>
          )}
          <label className="edit-row">
            <span>Add to</span>
            <select className="tag-select" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">A new cart</option>
              {carts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {!into && (
            <label className="edit-row">
              <span>Cart name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
        </>
      )}
      <div className="row">
        {src && (
          <button className="primary" disabled={!items.length} onClick={() => (close(), save(items, into, name.trim() || 'Imported parts', learned))}>
            Import {items.length} {items.length === 1 ? 'part' : 'parts'}
          </button>
        )}
        <button onClick={close}>Cancel</button>
      </div>
    </Dialog>
  );
}
