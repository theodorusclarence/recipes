const query = new URLSearchParams(location.search);
const isMenu = query.get('kind') === 'menu';
const presentation = query.get('presentation') ?? query.get('default') ?? 'popover';
const phone = presentation === 'auto' ? matchMedia('(max-width: 767px) and (pointer: coarse)') : null;
const trigger = document.querySelector('#trigger');
const picker = document.querySelector('#picker');
const choices = document.querySelector('#choices');
const search = document.querySelector('#search');
const title = document.querySelector('#title');
const back = document.querySelector('#back');
const footer = document.querySelector('footer');
const mainTitle = isMenu ? 'File' : 'Choose person';
const people = [
  ['Design', ['Ari', 'Kim']],
  ['Engineering', query.has('long') ? Array.from({ length: 30 }, (_, i) => `Engineer ${i + 1}`) : ['Sam']],
];
let selected = 'Ari';
let inSubmenu = false;

function updateFade() {
  choices.style.setProperty('--top', Number(choices.scrollTop <= 1));
  choices.style.setProperty('--bottom', Number(choices.scrollHeight - choices.clientHeight - choices.scrollTop <= 1));
}

function choose(name) {
  selected = name;
  trigger.textContent = isMenu ? mainTitle : name;
  closePicker();
}

function renderChoices() {
  const groups = isMenu
    ? [['', inSubmenu ? ['Project Alpha'] : ['Open recent', 'Save']]]
    : people.map(([label, names]) => [label, names.filter((name) => name.toLowerCase().includes(search.value.toLowerCase()))]);
  choices.replaceChildren();
  for (const [label, names] of groups) {
    if (!names.length) continue;
    const section = document.createElement('section');
    const card = document.createElement('div');
    card.className = 'card';
    if (label) {
      const heading = document.createElement('h3');
      heading.textContent = label;
      heading.id = `group-${label}`;
      section.append(heading);
      card.setAttribute('role', 'group');
      card.setAttribute('aria-labelledby', heading.id);
    }
    for (const name of names) {
      const row = document.createElement('button');
      row.type = 'button';
      row.textContent = name;
      if (!isMenu) {
        row.setAttribute('aria-pressed', String(name === selected));
        if (name === selected) {
          const check = document.createElement('span');
          check.setAttribute('aria-hidden', 'true');
          check.textContent = '✓';
          row.append(check);
        }
      }
      row.addEventListener('click', () => {
        if (name === 'Open recent') {
          inSubmenu = true;
          renderChoices();
          back.focus();
        } else {
          choose(name);
        }
      });
      card.append(row);
    }
    section.append(card);
    choices.append(section);
  }
  title.textContent = inSubmenu ? 'Open recent' : mainTitle;
  back.hidden = !inSubmenu;
  choices.scrollTop = 0;
  updateFade();
}

function openPicker() {
  delete picker.dataset.searchEngaged;
  search.value = '';
  inSubmenu = false;
  renderChoices();
  const sheet = presentation === 'sheet' || phone?.matches;
  picker.dataset.presentation = sheet ? 'sheet' : 'popover';
  trigger.setAttribute('aria-expanded', 'true');
  if (sheet) {
    picker.removeAttribute('popover');
    picker.showModal();
  } else {
    const { left, bottom } = trigger.getBoundingClientRect();
    picker.style.setProperty('--anchor-left', `${left}px`);
    picker.style.setProperty('--anchor-bottom', `${bottom + 4}px`);
    picker.setAttribute('popover', 'auto');
    picker.showPopover();
  }
  updateFade();
}

function restoreTrigger() {
  trigger.setAttribute('aria-expanded', 'false');
  trigger.focus();
}

function closePicker() {
  if (picker.open) picker.close();
  else if (picker.matches(':popover-open')) picker.hidePopover();
  restoreTrigger();
}

trigger.textContent = mainTitle;
picker.setAttribute('aria-label', mainTitle);
title.hidden = query.has('untitled');
search.hidden = isMenu;
footer.hidden = isMenu || !query.has('footer');
trigger.addEventListener('click', openPicker);
picker.addEventListener('close', restoreTrigger);
picker.addEventListener('toggle', (event) => {
  if (picker.hasAttribute('popover') && event.newState === 'closed') restoreTrigger();
});
picker.addEventListener('click', (event) => {
  if (event.target !== picker || !picker.open) return;
  const box = picker.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closePicker();
});
document.querySelector('#close').addEventListener('click', closePicker);
document.querySelector('#create').addEventListener('click', () => choose('New person'));
back.addEventListener('click', () => {
  inSubmenu = false;
  renderChoices();
  choices.querySelector('button').focus();
});
search.addEventListener('input', renderChoices);
search.addEventListener('focus', () => { picker.dataset.searchEngaged = ''; });
choices.addEventListener('scroll', updateFade);
new ResizeObserver(updateFade).observe(choices);
