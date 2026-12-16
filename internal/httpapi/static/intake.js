// One decision per screen. Identification remains durable when the user leaves.
let flow = { kind: '', photos: [], text: '' };
let flowTimer, flowEpoch = 0;
document.body.addEventListener('identificationReady', event => {
  if (workspaceMode === 'intake' && flow.job?.id === event.detail.id && stage.querySelector('.processing-status')) openIdentification(event.detail.id);
});
for (const errorEvent of ['htmx:responseError', 'htmx:sendError', 'htmx:timeout']) document.body.addEventListener(errorEvent, event => {
  const target = event.detail.elt;
  if (target?.matches('.processing-status')) {
    target.replaceChildren(el('p', '', 'The connection was interrupted. Your photos and job are saved.'), button('Check again', () => openIdentification(flow.job.id), 'secondary'));
  }
});
const intakeNav = button('Pending items', () => showIntake(), 'nav-button', 'camera');
document.querySelector('.library-sidebar nav').insertBefore(intakeNav, document.querySelector('#review-changes'));
document.querySelector('#add-item').onclick = () => showCapture();
const previousWorkspace = setWorkspace;
setWorkspace = function(mode) {
  previousWorkspace(mode);
  document.body.classList.toggle('workflow-mode', mode === 'intake');
  intakeNav.classList.toggle('selected', mode === 'intake');
  if (mode === 'intake') intakeNav.setAttribute('aria-current', 'page'); else intakeNav.removeAttribute('aria-current');
  if (mode === 'intake') {
    document.querySelector('.library-heading h1').textContent = flow.job?.item_id ? 'Find item details' : 'Add to your collection';
    document.querySelector('#collection-navigation').hidden = true;
    document.querySelector('#add-item').hidden = true;
  } else {
    clearTimeout(flowTimer); flowEpoch++;
  }
};
function flowError(host, error) { host.textContent = error.message || String(error); host.setAttribute('role', 'alert'); }
function flowScreen(step, title, description) {
  clearTimeout(flowTimer); flowEpoch++; libraryGeneration++; requestGeneration++; currentResponse = null;
  setWorkspace('intake'); stage.replaceChildren();
  const root = el('section', 'flow-screen');
  const progress = el('nav', 'flow-progress'); progress.setAttribute('aria-label', 'Add item progress');
  ['Type', 'Photos', 'Match', 'Save'].forEach((label, index) => {
    const node = el('span', index === step ? 'current' : index < step ? 'complete' : '', `${index + 1}. ${label}`);
    if (index === step) node.setAttribute('aria-current', 'step'); progress.append(node);
  });
  setDialog({icon: /Saved/.test(title)?'celebrating':/identifying|Preparing|Starting/.test(title)?'thinking':'ready',message: step===2?'Let’s check the identity and choose the right version together.': description||title});
  const heading = el('header', 'flow-heading'); heading.append(el('h2', '', title));
  if (description) heading.append(el('p', 'muted', description));
  const body = el('div', 'flow-body'), actions = el('footer', 'flow-actions');
  root.append(progress, heading, body, actions); stage.append(root);
  return { root, body, actions, epoch: flowEpoch };
}
function sourceLink(card) {
  const a = el('a', 'source-link', `${card.source || 'Source'} ↗`);
  if (/^https:\/\/(musicbrainz\.org|www\.wikidata\.org|amiiboapi\.org)\//.test(card.url || '')) {
    a.href = card.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  }
  return a;
}
function factCard(card, compact = false) {
  const root = el('section', compact ? 'identity-card compact' : 'identity-card'); root.dataset.layout=card.layout||'identity';
  root.append(el('h3', '', card.title));
  if (card.subtitle) root.append(el('p', 'identity-subtitle', card.subtitle));
  const facts = el('dl', 'identity-facts');
  for (const fact of (card.facts || []).slice(0, 4)) { facts.append(el('dt', '', fact.label), el('dd', '', fact.value)); }
  root.append(facts, sourceLink(card)); return root;
}
function jobPhoto(job) {
  const frame = el('div', 'flow-picture');
  const p = job.photos?.find(photo => photo.id === flow.primaryPhotoID) || job.photos?.[0];
  if (p) {
    const image = el('img'); image.alt = job.result?.title || 'Your photographed item';
    image.src = `/api/intake/${job.id}/photos/${p.id}/original`;
    image.onclick = () => showItemImage(image.alt, image.src); frame.append(image);
    if (job.photos.length > 1) {
      const photos = el('div', 'photo-switcher'); photos.setAttribute('role', 'group'); photos.setAttribute('aria-label', 'Your uploaded photos');
      for (const [index, photo] of job.photos.entries()) {
        const pick = button(String(index + 1), () => {
          image.src = `/api/intake/${job.id}/photos/${photo.id}/original`;
          flow.primaryPhotoID = photo.id;
          photos.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === pick)));
        }, 'secondary');
        pick.setAttribute('aria-label', `View photo ${index + 1}`); pick.setAttribute('aria-pressed', String(photo.id === p.id)); photos.append(pick);
      }
      frame.append(photos);
      if (job.state === 'review') frame.append(el('p', 'photo-selection-note', 'The selected photo will be your primary picture when you save.'));
    }
  } else frame.append(icon('box'));
  return frame;
}
function rememberJob(id) { updateViewURL(`/identify/${encodeURIComponent(id)}`); }
function releaseDraft() { for (const p of flow.photos || []) URL.revokeObjectURL(p.url); }
function showCapture(kind = '') {
  if (activeController) return;
  releaseDraft(); flow = { kind, profile:libraryTypes.find(p=>p.name===kind), photos: [], text: '' };
  updateViewURL('/capture', { category: kind });
  if (kind && flow.profile) return photoStep();
  return typeStep(kind);
}
async function typeStep(requestedKind = '') {
  if (!requestedKind) updateViewURL('/capture');
  const screen = flowScreen(0, 'What are you adding?', 'Choose an item type. Remy will use its fields, catalogue sources and instructions.');
  screen.body.append(el('p', 'muted', 'Loading your item types…'));
  try { await loadLibraryMeta(); } catch(e) { flowError(screen.body,e);return; }
  if(screen.epoch!==flowEpoch)return;
  const requested = libraryTypes.find(p => p.name === requestedKind);
  if (requested) { flow.profile = requested; flow.kind = requested.name; return photoStep(); }
  const options=el('div','kind-grid');
  for(const profile of libraryTypes){
    const choice=button('',()=>{flow.profile=profile;flow.kind=profile.name;photoStep();},'kind-choice');
    choice.append(el('strong','',profile.name),el('span','muted',profile.description||'Use this type’s fields and catalogue settings'));options.append(choice);
  }
  screen.body.replaceChildren(options);
  if(!libraryTypes.length)screen.body.append(el('p','','Create an item type in Administration to get started.'));
  screen.actions.append(button('Back to collection',()=>showLibrary()),button('Enter details myself',()=>openCatalog(),'plain-button'));
}
function photoStep() {
  updateViewURL('/capture', { category: flow.kind });
  const screen = flowScreen(1, `Photograph your ${flow.kind || 'item'}`, 'Show the front and any identifying details: the back, base, label, model number or packaging. Remy will use the instructions for this item type.');
  const files = el('input'); files.type = 'file'; files.multiple = true; files.accept = 'image/jpeg,image/png,image/gif'; files.hidden = true; files.setAttribute('aria-label', 'Choose item photos');
  const camera = el('input'); camera.type = 'file'; camera.accept = 'image/*'; camera.setAttribute('capture', 'environment'); camera.hidden = true;
  const photos = el('div', 'capture-strip'), status = el('p', 'flow-status'); status.setAttribute('role', 'status');
  const next = button('Find this item →', uploadDraft, '');
  const render = () => {
    photos.replaceChildren(); next.disabled = !flow.photos.length;
    for (const [index, p] of flow.photos.entries()) {
      const box = el('div', 'capture-thumb'), image = el('img'); image.src = p.url; image.alt = p.file.name;
      box.append(image, button('Remove', () => { URL.revokeObjectURL(p.url); flow.photos.splice(index, 1); render(); }, 'plain-button')); photos.append(box);
    }
  };
  const add = input => {
    for (const file of Array.from(input.files || [])) {
      if (flow.photos.length >= 8) { status.textContent = 'Use up to eight photos of one item.'; break; }
      if (file.size > 12 * 1024 * 1024) { status.textContent = 'Each photo needs to be under 12 MB.'; continue; }
      flow.photos.push({ file, url: URL.createObjectURL(file) });
    }
    input.value = ''; render();
  };
  files.onchange = () => add(files); camera.onchange = () => add(camera);
  const capture = el('div', 'capture-options'); capture.append(button('Take a photo', () => camera.click(), '', 'camera'), button('Choose photos', () => files.click(), 'secondary', 'photo'), files, camera);
  const clue = el('div', 'hint-box');
  const text = el('textarea'); text.rows = 2; text.placeholder = 'Brand, name, series, edition, or anything Remy should check'; text.value = flow.text; text.setAttribute('aria-label', 'Hint for Remy'); text.oninput = () => flow.text = text.value;
  clue.append(labeled('Add a hint for Remy (optional)', text));
  screen.body.append(capture, photos, clue, status);
  screen.actions.append(button('← Change type', () => typeStep()), next); render();
  async function uploadDraft() {
    next.disabled = true; status.textContent = 'Saving your photos…';
    const body = new FormData(); body.append('category', flow.kind); if(flow.profile) body.append('template_id',flow.profile.id); body.append('text', flow.text); flow.photos.forEach(p => body.append('images', p.file));
    try { const job = await api('/api/intake', { method: 'POST', body }); releaseDraft(); flow.photos = []; await openIdentification(job.id); }
    catch (e) { flowError(status, e); next.disabled = false; }
  }
}
async function showIntake(page = 0, replace = false) {
  if (activeController) return;
  updateViewURL('/pending', { page: page ? page + 1 : '' }, replace);
  const screen = flowScreen(-1, 'Pending items', 'Pick up where you left off, or photograph another item.');
  screen.root.querySelector('.flow-progress').hidden = true;
  document.querySelector('.library-heading h1').textContent = 'Pending items';
  screen.actions.append(button('Back to collection', () => showLibrary()), button('Add an item', () => showCapture(), ''));
  const list = el('div', 'pending-list'); screen.body.append(list);
  list.append(el('p', 'muted', 'Loading pending items…'));
  let previous = '';
  async function refresh() {
    try {
      const data = await api(`/api/intake/pending?limit=6&offset=${page * 6}`);
      if (screen.epoch !== flowEpoch) return;
      const pages = Math.max(1, Math.ceil(data.total / 6));
      if (page >= pages) { showIntake(pages - 1, true); return; }
      const signature = JSON.stringify([data.jobs, data.total]);
      if (signature !== previous) {
        previous = signature; list.replaceChildren();
        if (!data.jobs.length) list.append(el('p', 'empty', 'Everything is up to date.'));
        for (const j of data.jobs) {
          const row = button('', () => openIdentification(j.id), 'pending-row');
          if (j.photo_id) { const image = el('img'); image.src = `/api/intake/${j.id}/photos/${j.photo_id}/thumbnail`; image.alt = ''; row.append(image); }
          const info = el('span'); info.append(el('strong', '', j.title || j.category || 'Photographed item'), el('small', '', j.state === 'review' ? 'Ready to check →' : j.state === 'failed' ? 'Needs another try →' : 'Remy is identifying it…')); row.append(info); list.append(row);
        }
        if (pages > 1) {
          const nav = el('div', 'actions');
          const prev = button('Previous', () => showIntake(page - 1)); prev.disabled = !page;
          const next = button('Next', () => showIntake(page + 1)); next.disabled = page + 1 >= pages;
          nav.append(prev, el('span', 'muted', `${page + 1} / ${pages}`), next); list.append(nav);
        }
      }
      if (data.processing) flowTimer = setTimeout(refresh, 5000);
    } catch (e) { if (screen.epoch === flowEpoch) flowError(list, e); }
  }
  await refresh();
}
async function openIdentification(id) {
  clearTimeout(flowTimer); rememberJob(id);
  const screen = flowScreen(2, 'Remy is identifying your item', 'Your photos are saved. You can leave this screen and come back later.');
  let job;
  try { [job] = await Promise.all([api(`/api/intake/${id}?compact=1`), libraryTypes.length ? Promise.resolve() : loadLibraryMeta()]); } catch (e) { if (screen.epoch === flowEpoch) flowError(screen.body, e); return; }
  if (screen.epoch !== flowEpoch) return;
  if(flow.job?.id!==job.id){delete flow.customTitle;delete flow.personalAttributes;delete flow.primaryPhotoID;}
 flow.job = job; flow.kind = job.category; flow.profile=libraryTypes.find(p=>p.id===job.input?.template_id)||libraryTypes.find(p=>p.name===job.category); flow.cards = []; flow.selected = [];
 document.querySelector('.library-heading h1').textContent=job.item_id?'Find item details':'Add to your collection';
  if (job.state === 'approved') return savedStep(job);
  if (job.state === 'review') return matchStep(job);
  if (['rejected', 'search_only'].includes(job.state)) {
    screen.body.append(jobPhoto(job), el('p', '', job.state === 'search_only' ? 'Kept as an identification without adding another owned item.' : 'This identification was discarded.'));
  } else if (job.state === 'failed') {
    screen.body.append(jobPhoto(job), el('p', '', 'Remy could not finish identifying this item. Your photos are saved.'), button('Try again', () => jobAction(job, 'retry')));
    appendReviewHint(screen, job);
    appendMorePhotos(screen, job);
  } else {
    const status = el('div', 'processing-status');
    status.setAttribute('hx-get', `/api/intake/${id}/status`);
    status.setAttribute('hx-trigger', 'load'); status.setAttribute('hx-swap', 'outerHTML'); status.setAttribute('hx-request', JSON.stringify({timeout:15000}));
    status.setAttribute('role', 'status'); status.append(el('span', 'photo-analysis-spinner'), el('p', '', 'Remy is identifying your item. Your photos are saved.'));
    screen.body.append(jobPhoto(job), status);
    if (window.htmx) htmx.process(status);
  }
  screen.actions.append(button('Pending items', () => showIntake()), button('Photograph another', () => showCapture(job.category), ''));
}
function hasCatalogueProviders(job) {
  const providers = job.input?.policy?.providers ?? flow.profile?.intake_config?.providers;
  return !Array.isArray(providers) || providers.length > 0;
}
function suggestedAttributesForJob(job, excludedKeys = []) {
  const raw = job.result?.suggested_attributes;
  if (!raw || typeof raw !== 'object') return {};
  const excluded = new Set(['title', 'links', ...excludedKeys]);
  const known = new Set((graphVocabulary.fields || []).map(f => f.key));
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (excluded.has(key) || !known.has(key) || value === undefined || value === null || value === '') continue;
    out[key] = value;
  }
  return out;
}
async function matchStep(job) {
  const screen = flowScreen(2, 'Is this the right item?', 'Check the name, series and version. Choose another suggestion if it fits better.');
  screen.body.append(jobPhoto(job), el('div', 'processing-status', 'Preparing the relevant details…'));setDialog({icon:'thinking',message:'I’m putting the useful catalogue details together for you.'});
  let cards, cardData;
  try { cardData = await api(`/api/intake/${job.id}/cards`); cards = cardData.cards || []; } catch (e) { flowError(screen.body, e); return; }
  if (screen.epoch !== flowEpoch) return;
  flow.consoleHints = cardData.console_hints || []; flow.consoleHint = cardData.console_hint || {};
  flow.job = job; flow.cards = cards.map((card, index) => ({...card, title: card.title || job.result.matches[index]?.candidate.label || job.result.title || 'Unidentified item'})); cards = flow.cards;setDialog({icon:'ready',message:'Please check the version. You can choose another suggestion or paste a catalogue URL.'});
  const rank={confident:0,partial:1,ambiguous:2,rejected:3};
 const available = (job.result.matches || []).map((m, index) => ({ ...m, index })).sort((a,b)=>(rank[a.confidence]??2)-(rank[b.confidence]??2));
  const parts = available.length > 1 && available.every(m => m.role === 'component');
  if (!available.length) {
    if (!hasCatalogueProviders(job) && !job.item_id) {
      screen.root.querySelector('h2').textContent = 'Remy analyzed your photo';
      const headingDesc = screen.root.querySelector('.flow-heading p');
      if (headingDesc) headingDesc.textContent = 'Review Remy’s notes below, then select your attributes and save.';
      setDialog({icon:'ready',message:'I looked over your photos and suggested attributes you can review and adjust before saving.'});
      const layout = el('div', 'match-layout'), summary = el('section', 'identity-card');
      summary.append(el('h3', '', job.result?.title || flow.kind || 'Photographed item'));
      if (job.result?.notes) summary.append(el('p', 'match-explanation', job.result.notes));
      const suggested = suggestedAttributesForJob(job);
      const suggestedEntries = Object.entries(suggested);
      if (suggestedEntries.length) {
        const facts = el('dl', 'identity-facts');
        for (const [key, value] of suggestedEntries) {
          const label = graphVocabulary.fields.find(f => f.key === key)?.label || prettyKey(key);
          facts.append(el('dt', '', label), el('dd', '', typeof formatValue === 'function' ? formatValue(value) : String(value)));
        }
        summary.append(facts);
      }
      layout.append(jobPhoto(job), summary);
      screen.body.replaceChildren(layout);
      screen.actions.append(
        button('Try again', () => jobAction(job, 'retry')),
        button('Search a catalogue', () => searchStep(job), 'plain-button'),
        button('Review attributes & save →', () => { flow.selected = []; saveStep(job); }, '')
      );
    } else {
      screen.body.replaceChildren(jobPhoto(job), el('p', '', 'I couldn’t confirm a catalogue match yet. Try a clearer view of the base, label or packaging, or search by name.'));
      screen.actions.append(button('Try again', () => jobAction(job, 'retry')), button('Search by name', () => searchStep(job), ''));
      if(!job.item_id) screen.body.append(button('Enter a name and save without a match', () => { flow.selected = []; saveStep(job); }, 'plain-button'));
    }
  } else if (parts) {
    screen.root.querySelector('h2').textContent = 'Check what is inside';
    const layout = el('div', 'match-layout'), contents = el('section', 'identity-card');
    contents.append(el('h3', '', job.result.title), el('p', 'muted', 'These are the works inside your set. The retail edition may still be unknown.'));
    const selected = new Set(available.filter(m => m.confidence !== 'rejected').map(m => m.index));
    for (const m of available) { const card = cards[m.index]; const label = el('label', 'contained-choice'), check = el('input'); check.type = 'checkbox'; check.checked = selected.has(m.index); check.onchange = () => check.checked ? selected.add(m.index) : selected.delete(m.index); const name = el('span'); name.append(el('strong', '', card?.title || m.candidate.label)); const date = card?.facts?.find(f => f.label === 'Original release')?.value; if (date || card?.subtitle) name.append(el('small', 'muted', [card?.subtitle, date?.slice(0, 4)].filter(Boolean).join(' · '))); label.append(check, name); contents.append(label); }
    layout.append(jobPhoto(job), contents); screen.body.replaceChildren(layout);
    screen.actions.append(button('Search for another title', () => searchStep(job)), button('Review and save →', () => { flow.selected = [...selected]; saveStep(job); }, ''));
  } else {
    let option = 0;
    function render() {
      const m = available[option], card = cards[m.index] || { title: m.candidate.label, facts: [], source: m.candidate.provider, url: m.candidate.uri };
      const layout = el('div', 'match-layout'), detail = factCard(card);
      const label = { confident: 'Looks like a match', partial: 'Please check the version', ambiguous: 'Several versions look similar', rejected: 'Another version you can choose' }[m.confidence] || 'Please check this match';
      detail.prepend(el('p', 'match-certainty', label));
      if(m.confidence==='rejected')detail.append(el('p','match-explanation','Remy suggested another version, but you can choose this one if it matches your item.'));
 else if (m.reason) detail.append(el('p', 'match-explanation', m.reason.length > 180 ? m.reason.slice(0, 177) + '…' : m.reason));
      if (available.length > 1) { const choices = el('div', 'variant-controls'), prev = button('←', () => { option--; render(); }), next = button('→', () => { option++; render(); }); prev.setAttribute('aria-label', 'Previous version'); next.setAttribute('aria-label', 'Next version'); prev.disabled = !option; next.disabled = option === available.length - 1; choices.append(prev, el('span', '', `Version ${option + 1} of ${available.length}`), next); detail.append(choices); }
      layout.append(jobPhoto(job), detail); screen.body.replaceChildren(layout);
      if (available.length > 1) {
        const options = el('div', 'match-options'); options.setAttribute('role', 'group'); options.setAttribute('aria-label', 'Suggested matches');
        for (const [position, alternative] of available.entries()) {
          const c = cards[alternative.index] || {title:alternative.candidate.label};
          const choice = button('', () => { option = position; render(); }, 'match-option' + (position === option ? ' selected' : ''));
          choice.setAttribute('aria-pressed', String(position === option));
          choice.append(el('strong', '', c.title), el('span', '', c.subtitle || alternative.candidate.description || 'Check this version'));
          options.append(choice);
        }
        screen.body.append(options);
      } screen.actions.replaceChildren(button('Find a different match', () => searchStep(job)), button('Use this match →', () => { flow.selected = [m.index]; saveStep(job); }, ''));
      ownershipNote(job, screen.body, screen.epoch);
    }
    render();
  }
  appendReviewHint(screen, job);
  appendMorePhotos(screen, job);
  screen.body.append(button('Discard this identification', () => jobAction(job, 'reject'), 'plain-button quiet-action'));
}
function appendReviewHint(screen, job) {
  const box = el('section', 'hint-box review-hint');
  const input = el('textarea');
  input.rows = 2;
  input.value = job.input?.text || '';
  input.placeholder = 'Add a brand, name, color, or clue and ask Remy to try again…';
  input.setAttribute('aria-label', 'Hint for Remy');
  const retry = button('Try again with hint', () => jobAction(job, 'retry', input.value.trim()), 'secondary');
  box.append(labeled('Add or refine a hint for Remy', input), retry);
  screen.root.insertBefore(box, screen.actions);
}
function appendMorePhotos(screen, job) {
  if (job.item_id || (job.photos || []).length >= 8) return;
  const recovery = el('div', 'flow-body');
  recovery.append(button('Add photos and try again', () => morePhotosStep(job), 'secondary'));
  screen.root.insertBefore(recovery, screen.actions);
}
function morePhotosStep(job) {
  const screen = flowScreen(2, 'Show Remy another angle', 'Add a clear view of the base, label or packaging. Remy will search again using all your photos.');
  const selected = [], strip = el('div', 'capture-strip'), status = el('p', 'flow-status');
  status.setAttribute('role', 'status');
  const files = el('input'); files.type = 'file'; files.multiple = true; files.accept = 'image/jpeg,image/png,image/gif'; files.hidden = true;
  files.setAttribute('aria-label', 'Choose additional photos');
  const camera = el('input'); camera.type = 'file'; camera.accept = files.accept; camera.setAttribute('capture', 'environment'); camera.hidden = true;
  camera.setAttribute('aria-label', 'Take an additional photo');
  const next = button('Search again with these photos', async () => {
    next.disabled = true; back.disabled = true; choose.disabled = true; take.disabled = true;
    strip.querySelectorAll('button').forEach(b => b.disabled = true);
    status.textContent = 'Saving photos and restarting identification…';
    const body = new FormData(); selected.forEach(file => body.append('images', file));
    try {
      await api(`/api/intake/${job.id}/photos`, {method: 'POST', body});
      if (screen.epoch === flowEpoch) await openIdentification(job.id);
    } catch (e) {
      if (screen.epoch !== flowEpoch) return;
      status.textContent = e.message; next.disabled = false; back.disabled = false; choose.disabled = false; take.disabled = false;
      strip.querySelectorAll('button').forEach(b => b.disabled = false);
    }
  }, '');
  const back = button('Cancel', () => openIdentification(job.id));
  function render() {
    strip.replaceChildren(); next.disabled = !selected.length;
    selected.forEach((file, index) => {
      const box = el('div', 'capture-photo');
      box.append(el('span', '', file.name), button('Remove', () => { selected.splice(index, 1); render(); }, 'plain-button'));
      strip.append(box);
    });
  }
  function add(input) {
    status.textContent = '';
    for (const file of input.files) {
      if (selected.length + (job.photos || []).length >= 8) { status.textContent = 'Use up to eight photos of one item.'; break; }
      if (!['image/jpeg','image/png','image/gif'].includes(file.type) || file.size > 12 * 1024 * 1024) { status.textContent = 'Choose JPEG, PNG or GIF photos up to 12 MB each.'; continue; }
      selected.push(file);
    }
    input.value = ''; render();
  }
  files.onchange = () => add(files); camera.onchange = () => add(camera);
  const choose = button('Choose photos', () => files.click(), 'secondary'), take = button('Take a photo', () => camera.click());
  screen.body.append(jobPhoto(job), el('p', 'muted', `${job.photos.length} saved photo${job.photos.length === 1 ? '' : 's'} will be kept.`), take, choose, files, camera, strip, status);
  screen.actions.append(back, next); render();
}
async function ownershipNote(job, host, epoch) {
  const note = el('div', 'ownership-note'); host.append(note);
  try {
    const data = await api(`/api/intake/${job.id}/ownership`); if (epoch !== flowEpoch || !note.isConnected) return;
    const seen = new Set(); const owned = (data.ownership || []).filter(o => { if (seen.has(o.item.id)) return false; seen.add(o.item.id); return true; });
    if (owned.length) { note.append(el('strong', '', 'You may already own this'), el('p', '', owned.slice(0, 2).map(o => o.item.title).join(' · '))); if (!job.item_id) note.append(button('Keep this as a search only', () => jobAction(job, 'search_only'), 'plain-button')); }
  } catch (_) { /* Ownership hints must not prevent reviewing the identity. */ }
}
function saveStep(job) {
  const screen = flowScreen(3, job.item_id ? 'Save these details?' : 'Add this to your collection?', job.item_id ? 'Your personal notes and photos stay with the item. The selected catalogue records will be linked to it.' : 'Your photo and the selected catalogue match will be kept together.');
  const title = el('input'); const chosen=flow.cards[flow.selected[0]];
 const keys = job.input?.field_keys || (flow.profile?.attributes || []).map(f => f.key);
 const inferredTitle = job.result?.inferred?.title;
 const normalizeTitle = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
 const sameWork = chosen && inferredTitle && (` ${normalizeTitle(inferredTitle)} `).includes(` ${normalizeTitle(chosen.title)} `);
 const suggested=chosen && flow.selected.length===1 && job.result.matches[flow.selected[0]].role!=='component' ? (keys.includes('console') && sameWork ? inferredTitle : [chosen.title,chosen.subtitle].filter(Boolean).join(' — ')) : job.result.title||chosen?.title||'';
 title.value = flow.customTitle ?? suggested;title.oninput=()=>flow.customTitle=title.value; title.setAttribute('aria-label', 'Item name');
  const layout = el('div', 'match-layout'), detail = el('section', 'identity-card');
  if (job.item_id) detail.append(el('h3', '', job.input.text.split('\n')[0] || job.result.title)); else detail.append(labeled('Name in your collection', title));
  if (!flow.selected.length) {
    if (!hasCatalogueProviders(job) && job.result?.notes) detail.append(el('p', 'match-explanation', job.result.notes));
    else if (hasCatalogueProviders(job)) detail.append(el('p', 'muted', 'No external catalogue record will be linked yet.'));
  }
  for (const index of flow.selected) { const c = flow.cards[index]; if (!c) continue; detail.append(factCard(c, true)); }
  layout.append(jobPhoto(job), detail); screen.body.append(layout);
  let personalEditor, replaceMatch;
  const consoleReview = !job.item_id ? consoleEditor(job) : null;
  if (consoleReview) screen.body.append(consoleReview.root);
  if (job.item_id) {
    replaceMatch = el('input'); replaceMatch.type = 'checkbox';
    const replace = labeled('Replace previously linked catalogue matches with this selection', replaceMatch);
    screen.body.append(replace);
  }
  if (!job.item_id) {
    const excluded = consoleReview ? ['title', consoleReview.key] : ['title'];
    const suggested = suggestedAttributesForJob(job, excluded);
    const templateKeys = [...new Set([...(job.input?.field_keys || (flow.profile?.attributes||[]).map(f=>f.key)),...(job.input?.default_tags||flow.profile?.default_tags||[]).flatMap(tag=>graphVocabulary.tag_fields[tag]||[]),...Object.keys(suggested)])];
    const genericKeys = new Set(['title', 'condition', 'location', 'links', 'console']);
    const hasCustomFields = templateKeys.some(k => !genericKeys.has(k));
    const hasSuggestions = Object.keys(suggested).length > 0;
    const personal = el('details', 'personal-notes');
    if (hasCustomFields || hasSuggestions) personal.open = true;
    personal.append(el('summary', '', hasCustomFields || hasSuggestions ? 'Review & select attributes' : 'Add your own details (optional)'));
    personalEditor = fieldSetEditor({...(job.input?.default_values || flow.profile?.default_values),...suggested,...flow.personalAttributes}, templateKeys, excluded, suggested);
    const helper = hasSuggestions
      ? 'Remy suggested values from your photos. Keep, change, or clear any attribute before saving.'
      : hasCustomFields
        ? 'Select or enter the attributes for this item before saving.'
        : 'Location, condition and notes describe your own item. Catalogue facts stay linked to their source.';
    personal.append(el('p', 'muted', helper), personalEditor.root); screen.body.append(personal);
  }
  const status = el('p', 'flow-status'); status.setAttribute('role', 'status'); screen.body.append(status);
  const save = button(job.item_id ? 'Save match' : 'Add to my inventory', async () => {
    save.disabled = true; status.textContent = 'Saving…';
    try {
      if (consoleReview && !consoleReview.valid()) throw Error('Choose a console before saving. Approve any new console choice first.');
      const editorCheck = personalEditor?.valid?.();
      if (editorCheck && !editorCheck.ok) throw Error(editorCheck.message);
      if (personalEditor) flow.personalAttributes = personalEditor.read();
      if (consoleReview) flow.personalAttributes = {...flow.personalAttributes, [consoleReview.key]: consoleReview.value()};
      // This click explicitly confirms the concrete selection shown on this step.
      const pending = (await api('/api/proposals?limit=100')).proposals || [];
      for (const p of pending.filter(p => p.type === 'identification_link' && p.proposed_payload.job_id === job.id)) await api(`/api/proposals/${p.id}/decision`, { method: 'POST', body: JSON.stringify({ approve: false, reason: 'Superseded by the reviewed selection.' }) });
      const payload = { primary_photo_id: flow.primaryPhotoID || (!job.item_id ? job.photos?.[0]?.id : undefined), replace_existing: !!replaceMatch?.checked, confirm_alternative:flow.selected.some(index=>job.result.matches[index].confidence==='rejected'), selected: flow.selected, title: title.value, tags: intakeTags(job, consoleReview?.value()), attributes: { ...(flow.personalAttributes || {}), ...(title.value ? { title: title.value } : {}) } };
      const proposal = await api(`/api/intake/${job.id}/proposal`, { method: 'POST', body: JSON.stringify(payload) });
      await api(`/api/proposals/${proposal.id}/decision`, { method: 'POST', body: JSON.stringify({ approve: true }) });
      await loadLibraryMeta(); const saved = await api(`/api/intake/${job.id}?compact=1`); flow.savedTitle=job.item_id?job.input.text.split('\n')[0]:title.value; savedStep(saved);
    } catch (e) { try {const current=await api(`/api/intake/${job.id}?compact=1`);if(current.state==='approved'){savedStep(current);return}}catch(_){} flowError(status, e); save.disabled = false; }
  }, '');
  screen.actions.append(button('← Back to match', () => { if (personalEditor) flow.personalAttributes = personalEditor.read(); if (consoleReview) flow.personalAttributes = {...flow.personalAttributes, [consoleReview.key]:consoleReview.value()}; matchStep(job); }), save);
}
function intakeTags(job, console) {
  const tags = job.input?.default_tags || flow.profile?.default_tags || [job.category || 'Other'];
  const seen = new Set();
  return [...tags.filter(tag => !console || tag.trim().toLowerCase() !== 'consoles'), ...(console ? [console] : [])].map(tag => tag.trim()).filter(tag => {
    const key = tag.toLowerCase(); if (!tag || seen.has(key)) return false; seen.add(key); return true;
  });
}
// The owned console is a human decision, independent of a work's platform list.
function consoleEditor(job) {
  const keys = job.input?.field_keys || (flow.profile?.attributes || []).map(f => f.key);
  const key = keys.includes('console') ? 'console' : null;
  const definition = graphVocabulary.fields.find(f => f.key === key);
  if (!definition) return null;
  const root = el('section', 'identity-card'), input = el('input'), choices = el('datalist');
  choices.id = 'console-choices'; input.setAttribute('list', choices.id); input.setAttribute('aria-label', 'Console');
  const options = () => definition.config?.options || [];
  const hint = flow.consoleHints?.[flow.selected[0]] || flow.consoleHint || {};
  for (const value of [...new Set([hint.value, ...(hint.platforms || []), ...options(), 'Nintendo Switch', 'Nintendo Switch 2'].filter(Boolean))]) choices.append(new Option(value, value));
  input.value = flow.personalAttributes?.[key] ?? job.input?.default_values?.[key] ?? hint.value ?? '';

  const status = el('p', 'flow-status'), expansion = el('div'), tagPreview = el('p', 'muted'), warning = el('p', 'callout');
  let proposalID = null, proposedValue = '', busy = false;
  const allowed = () => definition.data_type !== 'enum' || options().includes(input.value.trim());
  function refresh() {
    expansion.replaceChildren();
    tagPreview.textContent = `Tags when saved: ${intakeTags(job, input.value.trim()).join(', ')}`;
    warning.textContent = input.value.trim() && hint.platforms?.length && !hint.platforms.includes(input.value.trim()) ? 'The catalogue does not list this console. Check the photo; catalogue coverage may be incomplete.' : '';
    warning.hidden = !warning.textContent;
    if (definition.data_type !== 'enum' || !input.value.trim() || allowed()) return;
    const value = input.value.trim();
    expansion.append(el('p', '', `Add “${value}” to the shared Console choices? Existing choices will be kept.`));
    const approve = button('Approve new console choice', async () => {
      if (busy) return; busy = true; approve.disabled = true; input.disabled = true;
      try {
        if (!proposalID || proposedValue !== value) {
          const proposal = await api('/api/proposals/graph', {method:'POST', body:JSON.stringify({operation:'extend_enum', key, config:{options:[value]}})});
          proposalID = proposal.id; proposedValue = value;
        }
        await api(`/api/proposals/${proposalID}/decision`, {method:'POST', body:JSON.stringify({approve:true})});
        await loadLibraryMeta(); definition.config = graphVocabulary.fields.find(f => f.key === key).config;
        refresh(); status.textContent = 'Console choice added. You can now save your item.';
      } catch(e) { flowError(status,e); }
      finally { busy = false; approve.disabled = false; input.disabled = false; }
    }, 'secondary');
    expansion.append(approve);
  }
  input.oninput = () => { flow.personalAttributes = {...flow.personalAttributes, [key]:input.value.trim()}; refresh(); };
  root.append(el('h3', '', 'Your game’s console'), el('p', 'muted', hint.reason || 'Choose the console shown on your case or cartridge.'), el('p', 'muted', 'Keep the suggestion or change it. Adding the item saves the console shown here.'));
  if (hint.platforms?.length) root.append(el('p', 'muted', `Catalogue platforms: ${hint.platforms.join(', ')}`));
  root.append(labeled('Console', input), choices, warning, expansion, tagPreview, status); refresh();
  return {root, key, value:() => input.value.trim(), valid:() => !!input.value.trim() && allowed() && !busy};
}
function savedStep(job) {
  const screen = flowScreen(3, 'Saved to your collection', 'Your item is saved. View it, or photograph the next one.');
  const name=el('h3','',flow.savedTitle||'Your item');screen.body.append(jobPhoto(job),name);
 api(`/api/items/${job.item_id}`).then(data=>{if(name.isConnected)name.textContent=(data.item||data).title||'Your item'}).catch(()=>{});
  screen.actions.append(button('View item', async () => { const item = await api(`/api/items/${job.item_id}`); setWorkspace('collection'); openItemDetail(item.item || item, {}); }), button('Add another', () => showCapture(job.category), ''));
}
async function jobAction(job, action, text) { try { const body = text !== undefined ? { action, text } : { action }; await api(`/api/intake/${job.id}/action`, { method: 'POST', body: JSON.stringify(body) }); if (action === 'retry') openIdentification(job.id); else showIntake(); } catch (e) { renderError(e); } }
function searchStep(job) {
  const screen = flowScreen(2, 'Find the right catalogue record', 'Search by the character or title. Choose the specific version that matches your photo.');
  const form = el('form', 'match-search'), provider = el('select'), query = el('input'); provider.setAttribute('aria-label', 'Catalogue'); query.setAttribute('aria-label', 'Character or title'); query.placeholder = 'For example, Mario or Link';
  const names = [['amiibo', 'Amiibo catalogue'], ['musicbrainz', 'Music releases'], ['wikidata', 'Films, games and more']];
  names.forEach(([value, label]) => { const option = el('option', '', label); option.value = value; provider.append(option); });
  provider.value = job.input?.policy?.providers?.[0] || flow.profile?.intake_config?.providers?.[0] || names[0][0];
  const submit = el('button', '', 'Search'); submit.type = 'submit'; form.append(provider, query, submit); const results = el('div', 'search-options'); screen.body.append(form, results);
  const pasted=el('form','manual-url-form'), url=field('', 'url');url.placeholder='Paste a catalogue URL';url.required=true;const resolve=el('button','secondary','Use catalogue URL');resolve.type='submit';pasted.append(labeled('Already found the record?',url),resolve);screen.body.append(pasted);pasted.onsubmit=async e=>{e.preventDefault();resolve.disabled=true;results.textContent='Remy is checking that catalogue record…';try{await api(`/api/intake/${job.id}/resolve`,{method:'POST',body:JSON.stringify({url:url.value})});openIdentification(job.id);}catch(error){flowError(results,error);}finally{resolve.disabled=false;}};
  form.onsubmit = async event => {
    event.preventDefault(); submit.disabled = true; results.replaceChildren(el('p', 'muted', 'Searching…'));
    try { const data = await api(`/api/authorities/search?provider=${provider.value}&q=${encodeURIComponent(query.value)}`); if (screen.epoch !== flowEpoch) return; results.replaceChildren(); for (const c of (data.candidates || []).slice(0, 8)) { const choice = button('', async () => { results.replaceChildren(el('p', 'muted', 'Checking that record…')); try { await api(`/api/intake/${job.id}/resolve`, { method: 'POST', body: JSON.stringify({ provider: c.provider, kind: c.kind, id: c.id }) }); openIdentification(job.id); } catch (e) { flowError(results, e); } }, 'search-option'); choice.append(el('strong', '', c.label), el('small', '', c.description)); results.append(choice); } if (!data.candidates?.length) results.append(el('p', '', 'No matches. Try just the character or title, without the year or format.')); }
    catch (e) { flowError(results, e); } finally { submit.disabled = false; }
  };
  screen.actions.append(button('← Back', () => matchStep(job)));
}
async function openEnrichment() {
  const screen = flowScreen(2, 'Find details for existing items', 'Choose an item in your collection and use “Find a match”. Each result is reviewed in the same short workflow.');
  screen.actions.append(button('Open collection', () => showLibrary(), ''));
}
async function researchItem(item) {
  flow.job={item_id:item.id};
 const screen = flowScreen(2, 'Starting identification', item.title);
  try { const data = await api('/api/intake/enrich', { method: 'POST', body: JSON.stringify({ item_id: item.id }) }); openIdentification(data.jobs[0].id); }
  catch (e) { flowError(screen.body, e); }
}
async function openCanonical(id) {
  updateViewURL(`/canonical/${encodeURIComponent(id)}`);
  setWorkspace('collection'); const generation = ++libraryGeneration;
  try { const data = await api(`/api/canonical/${id}/card`); if (generation !== libraryGeneration) return; stage.replaceChildren(factCard(data.card)); const owners = el('div', 'actions'); for (const item of data.owners || []) owners.append(button(`View ${item.title}`, () => openItemDetail(item, {}))); stage.append(owners); }
  catch (e) { if (generation === libraryGeneration) renderError(e); }
}
const baseProposalCard = proposalCard;
proposalCard = function(p, title) { if (p.type !== 'identification_link') return baseProposalCard(p, title); const card = el('article', 'card'); card.append(el('h3', '', p.proposed_payload.title || 'Check an item match'), button('Review match', () => openIdentification(p.proposed_payload.job_id), '')); return card; };
