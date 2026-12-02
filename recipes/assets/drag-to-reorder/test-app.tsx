// The page the tests drive: one flat list and one nested list, built by scripts/build-fixtures.mjs.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DragList, type DragItem } from './drag-list';

const flat: DragItem[] = ['Cash', 'Bank', 'Card', 'Wallet', 'Savings'].map((name) => ({
  id: name.toLowerCase(),
  name,
}));

const tree: Record<string, string[]> = {
  Food: ['Cafe', 'Groceries', 'Restaurant'],
  Transport: ['Fuel', 'Taxi'],
  Shopping: ['Clothes'],
  Bills: [],
  Health: [],
};
const nested: DragItem[] = Object.entries(tree).flatMap(([parent, kids]) => [
  { id: parent.toLowerCase(), name: parent, parentId: null },
  ...kids.map((kid) => ({ id: kid.toLowerCase(), name: kid, parentId: parent.toLowerCase() })),
]);

function Demo({ name, initial, nested }: { name: string; initial: DragItem[]; nested?: boolean }) {
  const [items, setItems] = useState(initial);
  return (
    <section data-case={name} data-order={items.map((i) => (i.parentId ? `${i.parentId}/${i.id}` : i.id)).join(',')}>
      <h2>{name}</h2>
      <div className="card">
        <DragList items={items} onChange={setItems} nested={nested} label={name} />
      </div>
    </section>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo name="flat" initial={flat} />
    <div className="spacer" />
    <Demo name="nested" initial={nested} nested />
    <div className="spacer" />
  </StrictMode>,
);
