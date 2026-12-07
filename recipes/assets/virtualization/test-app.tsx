// The page the tests drive, one case per `?case=`, built by scripts/build-fixtures.mjs.
// window.api holds each case's controls, so the tests change data the way an app would.
import { useVirtualizer } from '@tanstack/react-virtual';
import { StrictMode, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

import { VirtualList, type VirtualListHandle, type VirtualListState } from './virtual-list';

declare global {
  interface Window {
    api: Record<string, (...args: never[]) => unknown>;
    renders: Record<string, number>;
  }
}
window.api = {};
window.renders = {};

const params = new URLSearchParams(location.search);
const HEIGHT = 320;
const WORDS = 'the quick brown fox jumps over a lazy dog while seven bright cats nap under warm red rugs'.split(' ');

/** A fixed sequence of numbers in [0, 1), so every run gets the same rows. */
function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

interface Note {
  id: string;
  text: string;
}

let nextId = 0;
const random = seeded(7);
const makeNotes = (count: number, prefix = 'n'): Note[] =>
  Array.from({ length: count }, () => {
    const id = `${prefix}${nextId++}`;
    const words = Array.from({ length: 2 + Math.floor(random() * 40) }, () => WORDS[Math.floor(random() * WORDS.length)]);
    return { id, text: `${id}: ${words.join(' ')}` };
  });

const count = (id: string) => (window.renders[id] = (window.renders[id] ?? 0) + 1);
const noteKey = (note: Note) => note.id;

/** Rule 3: what the reader typed lives outside the row, keyed by id. */
const drafts = new Map<string, string>();

function NoteRow({ note }: { note: Note }) {
  count(note.id);
  const [draft, setDraft] = useState(() => drafts.get(note.id) ?? '');
  return (
    <div className="note" data-id={note.id}>
      <p>{note.text}</p>
      <input
        aria-label={`Reply to ${note.id}`}
        value={draft}
        onChange={(event) => {
          drafts.set(note.id, event.target.value);
          setDraft(event.target.value);
        }}
      />
    </div>
  );
}

const renderNote = (note: Note) => <NoteRow note={note} />;

/** Rules 3, 5, 6, 7, 9, 13, 15, 16: rows of any height, measured once they are drawn. */
function Measured() {
  const [notes, setNotes] = useState(() => makeNotes(2000));
  const [width, setWidth] = useState(360);
  const [mounted, setMounted] = useState(true);
  const saved = useRef<VirtualListState | undefined>(undefined);
  const list = useRef<VirtualListHandle>(null);
  Object.assign(window.api, {
    prepend: (n: number) => flushSync(() => setNotes((all) => [...makeNotes(n, 'p'), ...all])),
    remove: (id: string) => flushSync(() => setNotes((all) => all.filter((note) => note.id !== id))),
    grow: (id: string) =>
      flushSync(() => setNotes((all) => all.map((note) => (note.id === id ? { ...note, text: `${note.text} ${WORDS.join(' ').repeat(3)}` } : note)))),
    width: (px: number) => flushSync(() => setWidth(px)),
    unmount: () => flushSync(() => setMounted(false)),
    mount: () => flushSync(() => setMounted(true)),
    scrollToIndex: (index: number) => list.current?.scrollToIndex(index, 'start'),
  });
  return (
    <div className="frame" style={{ width }}>
      {mounted && (
        <VirtualList
          handle={list}
          label="Notes"
          items={notes}
          getKey={noteKey}
          renderRow={renderNote}
          height={HEIGHT}
          estimateHeight={96}
          gap={8}
          restore={saved.current}
          onSave={(state) => (saved.current = state)}
        />
      )}
    </div>
  );
}

interface Option {
  id: string;
  name: string;
  heading?: boolean;
}

const fruit = 'apple banana cherry date elder fig grape honeydew kiwi lemon mango nectarine olive peach quince'.split(' ');
const SECTIONS: Option[] = Array.from({ length: 20 }, (_, s) => [
  { id: `h${s}`, name: `Section ${s + 1}`, heading: true },
  ...Array.from({ length: 30 }, (_, i) => ({ id: `s${s}-${i}`, name: `${fruit[(s + i) % fruit.length]} ${s + 1}.${i + 1}` })),
]).flat();

const optionKey = (option: Option) => option.id;
const optionId = (option: Option) => `opt-${option.id}`;
const isHeading = (option: Option) => !!option.heading;
const optionHeight = (option: Option) => (option.heading ? 28 : 40);
const renderOption = (option: Option) => {
  count(option.id);
  return option.heading ? <div className="heading">{option.name}</div> : <div className="option">{option.name}</div>;
};

/** Rules 10, 11, 12, 17: a filterable list with sticky headings, driven from its search field. */
function Sections() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<number | null>(null);
  const items = useMemo(
    () => (query ? SECTIONS.filter((option) => !option.heading && option.name.includes(query)) : SECTIONS),
    [query],
  );
  const selectable = (index: number) => !items[index]?.heading;
  const move = (from: number, step: number) => {
    for (let i = from + step; i >= 0 && i < items.length; i += step) if (selectable(i)) return i;
    return from;
  };
  return (
    <div className="frame smooth">
      <input
        role="combobox"
        aria-label="Search"
        aria-controls="sections"
        aria-expanded="true"
        aria-activedescendant={active === null ? undefined : optionId(items[active])}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((current) => (current === null ? move(-1, 1) : move(current, step)));
        }}
      />
      <VirtualList
        label="Fruit"
        role="listbox"
        className="sections"
        items={items}
        getKey={optionKey}
        rowId={optionId}
        renderRow={renderOption}
        rowHeight={optionHeight}
        isSticky={isHeading}
        stickyHeight={28}
        activeIndex={active}
        resetKey={query}
        height={HEIGHT}
      />
    </div>
  );
}

const ROWS = Array.from({ length: 10_000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i + 1}` }));
const rowKey = (row: { id: string }) => row.id;
const rowHeight = () => 36;
const renderPlainRow = (row: { id: string; name: string }) => {
  count(row.id);
  return <div className="plain">{row.name}</div>;
};

/** Rules 1, 2, 4, 7, 19: ten thousand rows of a known height. */
function Fixed() {
  return (
    <div className="frame">
      <VirtualList label="Rows" items={ROWS} getKey={rowKey} renderRow={renderPlainRow} rowHeight={rowHeight} height={HEIGHT} />
    </div>
  );
}

/** Rule 14: a chat that opens at the newest message and follows new ones. */
function Chat() {
  const [messages, setMessages] = useState(() => makeNotes(300, 'm'));
  Object.assign(window.api, {
    append: () => flushSync(() => setMessages((all) => [...all, ...makeNotes(1, 'new')])),
    older: (n: number) => flushSync(() => setMessages((all) => [...makeNotes(n, 'old'), ...all])),
  });
  return (
    <div className="frame">
      <VirtualList
        label="Messages"
        items={messages}
        getKey={noteKey}
        renderRow={renderNote}
        height={HEIGHT}
        estimateHeight={96}
        gap={8}
        startAtEnd
        followOutput
      />
    </div>
  );
}

/** The "no" for rule 8: a plain useVirtualizer that waits for its ResizeObserver. */
function Observed() {
  const ref = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: ROWS.length, getScrollElement: () => ref.current, estimateSize: rowHeight, overscan: 5 });
  return (
    <div ref={ref} className="virtual-list" role="list" aria-label="Observed" style={{ height: HEIGHT }}>
      <div className="virtual-list-spacer" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((row) => (
          <div key={row.key} data-index={row.index} className="virtual-list-row" style={{ transform: `translateY(${row.start}px)` }}>
            {renderPlainRow(ROWS[row.index])}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Rule 8: lists mounted inside a closed popover, then shown. */
function Hidden() {
  const [open, setOpen] = useState(false);
  window.api.show = () => setOpen(true);
  return (
    <div className="frame" style={{ display: open ? 'block' : 'none' }}>
      <div data-variant="fixed">
        <VirtualList label="Fixed" items={ROWS} getKey={rowKey} renderRow={renderPlainRow} rowHeight={rowHeight} height={HEIGHT} />
      </div>
      <div data-variant="observed">
        <Observed />
      </div>
    </div>
  );
}

/** Rule 18: show a skeleton only when loading takes longer than 150ms. */
const SKELETON_DELAY_MS = 150;

function useAfter(ms: number, enabled: boolean) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, [ms, enabled]);
  return done;
}

function Loading() {
  const delay = Number(params.get('delay') ?? 600);
  const [rows, setRows] = useState<typeof ROWS | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setRows(ROWS), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  const late = useAfter(SKELETON_DELAY_MS, rows === null);
  if (rows) {
    return (
      <div className="frame">
        <VirtualList label="Rows" items={rows} getKey={rowKey} renderRow={renderPlainRow} rowHeight={rowHeight} height={HEIGHT} />
      </div>
    );
  }
  return (
    <div className="frame">
      <div className="skeleton" aria-busy="true" aria-label="Rows" style={{ height: HEIGHT }} data-shown={late || undefined}>
        {late && Array.from({ length: Math.ceil(HEIGHT / 36) }, (_, i) => <div key={i} className="skeleton-row" />)}
      </div>
    </div>
  );
}

const CASES: Record<string, () => ReactNode> = {
  measured: Measured,
  sections: Sections,
  fixed: Fixed,
  chat: Chat,
  hidden: Hidden,
  loading: Loading,
};

function App() {
  const Case = CASES[params.get('case') ?? 'fixed'];
  return <Case />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

