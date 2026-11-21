import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import Layout, { Hero } from '../components/Layout';
import { CameraIcon, LinkIcon, PencilIcon, TrashIcon, UploadIcon } from '../components/Icons';
import { Loading } from '../components/bits';
import CroppedPreview from '../components/CroppedPreview';
import PhotoCropper from '../components/PhotoCropper';
import { useConfirm, useToast } from '../context';
import { NUTRITION, lineText } from '../format';
import { loadImage, prepareUpload } from '../lib/crop';
import { forget, refresh, useData } from '../store';

/** Keep exactly one empty line at the end so there is always a place to type the next ingredient. */
export function withTrailingBlank(values, blank = '', isBlank = (x) => x === '') {
  const v = values.slice();
  while (v.length > 1 && isBlank(v[v.length - 1]) && isBlank(v[v.length - 2])) v.pop();
  if (!isBlank(v[v.length - 1])) v.push(blank);
  return v;
}

// An ingredient row: its text, and optionally the recipe on the site it links to (e.g. the pizza dough).
const BLANK_ING = { text: '', rid: null, open: false };
const ingBlank = (x) => x.text === '';
const withBlankIng = (values) => withTrailingBlank(values, BLANK_ING, ingBlank);

const blankSection = () => ({ title: '', values: [BLANK_ING] });
const blankSteps = () => ({ title: '', values: [''] });

function fromRecipe(r) {
  return {
    name: r.name,
    category: r.cat,
    time: r.time,
    serves: `${r.servesN} ${r.servesUnit}`,
    difficulty: r.difficulty,
    sections: r.sections.length
      ? r.sections.map((s) => ({
        title: s.title,
        values: withBlankIng(s.items.map((it) => ({ text: lineText(it), rid: it.rid || null, open: false }))),
      }))
      : [blankSection()],
    steps: r.steps.length ? r.steps.map((s) => ({ title: s.title, values: withTrailingBlank(s.items) })) : [blankSteps()],
    nutOn: !!r.nutrition,
    serving: r.nutrition?.serving || '',
    nut: r.nutrition?.values || {},
  };
}

const EMPTY = {
  name: '', category: '', time: '', serves: '', difficulty: 'Fácil',
  sections: [blankSection()], steps: [blankSteps()], nutOn: false, serving: '', nut: {},
};

export default function RecipeForm() {
  const { id } = useParams();
  const recipe = useData(id ? `recipes/${id}` : null);
  if (id && recipe.loading) return <Layout><Loading screen /></Layout>;
  if (id && !recipe.data) return <Layout><Loading empty="Receita não encontrada." /></Layout>;
  return (
    <Form key={id || 'new'} id={id} initial={id ? fromRecipe(recipe.data) : EMPTY} initialPhotos={id ? photosFrom(recipe.data) : []} />
  );
}

// No `accept` on the file input: with accept="image/*" phones open only the gallery, while without it they open
// the full file picker (OneDrive, Drive, Downloads...). Files that are not pictures are filtered out here.
const isPicture = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
const MAX_PHOTOS = 11; // the cover and up to 10 more
let keyCounter = 0;
const newKey = () => `n${++keyCounter}`;

/** The recipe's photos as one list: the cover first, then the others in their saved order. */
function photosFrom(r) {
  const out = [];
  if (r.img) out.push({ key: 'cover', where: 'cover', token: r.imgToken, url: r.img, original: r.imgOriginal, crop: r.crop });
  for (const p of r.photos || []) {
    out.push({ key: `p${p.id}`, where: p.id, token: p.token, url: p.img, original: p.imgOriginal, crop: p.crop });
  }
  return out;
}

function Form({ id, initial, initialPhotos }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const cats = useData('categories');
  const [f, setF] = useState(initial);
  // Photos: ONE list, the first is the cover. Saved ones carry `where` (their place on the server); new ones
  // carry `file` until they are uploaded on "Salvar". Each keeps the WHOLE picture and the chosen crop.
  const [photos, setPhotos] = useState(initialPhotos);
  const [coverAlive, setCoverAlive] = useState(initialPhotos.some((p) => p.where === 'cover'));
  const [cropping, setCropping] = useState(null); // { source, initial, fresh, key } while the dialog is open
  const [progress, setProgress] = useState(null); // { pct, index, count } while photos are being sent
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const focusNext = useRef(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const sortedCats = [...(cats.data || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const category = f.category || sortedCats[0]?.slug || '';
  const everyRecipe = useData('recipes');
  const linkable = [...(everyRecipe.data || [])]
    .filter((r) => String(r.id) !== String(id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  useEffect(() => { // while photos are being sent the page stays put, so the progress box is always in view
    if (!progress) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [!!progress]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => photosRef.current.forEach((p) => p.objUrl && URL.revokeObjectURL(p.objUrl)), []);
  useEffect(() => {
    if (focusNext.current) {
      document.getElementById(focusNext.current)?.focus();
      focusNext.current = null;
    }
  });

  /** One picture opens the crop dialog; several at once are added right away (the crop is chosen automatically). */
  async function addFiles(list) {
    const picked = [...list].filter(isPicture);
    if (!picked.length) return;
    const room = MAX_PHOTOS - photosRef.current.length;
    if (room <= 0) { toast(`No máximo ${MAX_PHOTOS} fotos por receita.`); return; }
    if (picked.length > room) toast(`Só cabem mais ${room} fotos, as outras foram ignoradas.`);
    const files = picked.slice(0, room);
    if (files.length === 1) { setCropping({ source: files[0], initial: null, fresh: files[0] }); return; }
    const added = [];
    for (const original of files) {
      try {
        const file = await prepareUpload(original, await loadImage(original));
        added.push({ key: newKey(), file, objUrl: URL.createObjectURL(original), crop: null });
      } catch {
        toast(`Não foi possível preparar ${original.name}.`);
      }
    }
    setPhotos((l) => [...l, ...added]);
  }

  async function cropChosen(chosen, img) {
    const dialog = cropping;
    setCropping(null);
    if (dialog.fresh) {
      try {
        const file = await prepareUpload(dialog.fresh, img);
        setPhotos((l) => [...l, { key: newKey(), file, objUrl: URL.createObjectURL(dialog.fresh), crop: chosen }]);
      } catch {
        toast('Não foi possível preparar essa foto.');
      }
    } else {
      setPhotos((l) => l.map((p) => (p.key === dialog.key ? { ...p, crop: chosen, cropDirty: !p.file } : p)));
    }
  }

  // Drag a photo over another to put it in that place (mouse and touch). The arrow keys do the same.
  const [dragging, setDragging] = useState(null);
  function startDrag(e, key) {
    if (e.button > 0 || e.target.closest('button')) return;
    setDragging(key);
    const over = (ev) => {
      const target = document.elementFromPoint?.(ev.clientX, ev.clientY)?.closest?.('[data-pkey]')?.dataset.pkey;
      if (!target || target === key) return;
      setPhotos((l) => {
        const from = l.findIndex((x) => x.key === key);
        const to = l.findIndex((x) => x.key === target);
        if (from < 0 || to < 0) return l;
        const next = l.slice();
        next.splice(to, 0, next.splice(from, 1)[0]);
        return next;
      });
    };
    const end = () => {
      setDragging(null);
      window.removeEventListener('pointermove', over);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', over);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }
  function onTileKey(e, i) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step || e.target !== e.currentTarget || i + step < 0 || i + step >= photos.length) return;
    e.preventDefault();
    move(i, step);
  }

  const move = (i, step) => setPhotos((l) => {
    const next = l.slice();
    [next[i], next[i + step]] = [next[i + step], next[i]];
    return next;
  });

  async function removePhoto(p) {
    if (p.file) { // not sent yet: just drop it
      URL.revokeObjectURL(p.objUrl);
      setPhotos((l) => l.filter((x) => x !== p));
      return;
    }
    const yes = await confirm({
      title: 'Apagar esta foto?', message: 'Você poderá enviar outra depois.', confirmLabel: 'Apagar',
    });
    if (!yes) return;
    try {
      await api.del(p.where === 'cover' ? `recipes/${id}/image` : `recipes/${id}/photos/${p.where}`);
      if (p.where === 'cover') setCoverAlive(false);
      setPhotos((l) => l.filter((x) => x.key !== p.key));
      await refresh((k) => k.startsWith('recipes') || k === 'categories');
    } catch {
      toast('Não foi possível apagar a foto.');
    }
  }

  /** After the recipe is saved: new crops, then the new pictures (with a % bar), then the final order. */
  async function savePhotos(rid) {
    const list = photos.map((p) => ({ ...p }));
    const sending = list.filter((p) => p.file);
    const totalBytes = Math.max(1, sending.reduce((n, p) => n + p.file.size, 0));
    let sentBytes = 0;
    let problems = 0;
    for (const p of list) {
      if (!p.cropDirty || !p.crop) continue;
      try {
        p.token = (await api.put(`recipes/${rid}/photos/crop`, { token: p.token, crop: p.crop })).token;
      } catch { problems += 1; }
    }
    if (sending.length) setProgress({ pct: 0, index: 1, count: sending.length });
    const uploaded = [];
    for (const [n, p] of sending.entries()) {
      const form = new FormData();
      form.append('image', p.file);
      if (p.crop) form.append('crop', JSON.stringify(p.crop));
      const show = (inFile) => setProgress({
        pct: Math.min(99, Math.floor(((sentBytes + inFile) / totalBytes) * 100)), index: n + 1, count: sending.length,
      });
      try {
        const res = await api.upload(`recipes/${rid}/photos`, form, (sent, all) => show(p.file.size * (sent / Math.max(all, 1))));
        p.token = res.token;
        uploaded.push(p);
      } catch { problems += 1; p.failed = true; }
      sentBytes += p.file.size;
      show(0);
    }
    if (sending.length) setProgress({ pct: 100, index: sending.length, count: sending.length });
    const kept = list.filter((p) => !p.failed);
    // what the server holds now: the saved photos in their saved order, then the new ones in upload order
    const onServer = [
      ...initialPhotos.map((p) => kept.find((k) => k.key === p.key)).filter(Boolean), ...uploaded,
    ].map((p) => p.token);
    const wanted = kept.map((p) => p.token);
    if (kept.length && (!coverAlive || onServer.some((t, i) => t !== wanted[i]))) {
      try { await api.put(`recipes/${rid}/photos/order`, { order: wanted }); } catch { problems += 1; }
    }
    if (problems) toast(problems === 1 ? 'Receita salva, mas uma foto não pôde ser salva.' : `Receita salva, mas ${problems} fotos não puderam ser salvas.`);
  }

  const setSection = (si, patch) =>
    set({ sections: f.sections.map((s, i) => (i === si ? { ...s, ...patch } : s)) });

  const setStepSection = (si, patch) =>
    set({ steps: f.steps.map((s, i) => (i === si ? { ...s, ...patch } : s)) });

  function onStep(si, i, value) {
    const values = f.steps[si].values.slice();
    values[i] = value;
    setStepSection(si, { values: withTrailingBlank(values) });
  }

  function onStepEnter(e, si, i) { // Enter starts the next step; Shift+Enter breaks the line inside one
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const values = f.steps[si].values.slice();
    values.splice(i + 1, 0, '');
    focusNext.current = `passo${si}_${i + 1}`;
    setStepSection(si, { values: withTrailingBlank(values) });
  }

  function onIngredient(si, ii, patch) {
    const values = f.sections[si].values.slice();
    values[ii] = { ...values[ii], ...patch };
    setSection(si, { values: withBlankIng(values) });
  }

  function onEnter(e, si, ii) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const values = f.sections[si].values.slice();
    values.splice(ii + 1, 0, BLANK_ING);
    focusNext.current = `ing${si}_${ii + 1}`;
    setSection(si, { values: withBlankIng(values) });
  }

  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim()) {
      setError('Dê um nome à receita.');
      document.getElementById('nome')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const body = {
      name: f.name,
      category,
      time: f.time,
      serves: f.serves,
      difficulty: f.difficulty,
      sections: f.sections.map((s) => ({
        title: s.title,
        items: s.values.filter((v) => v.text.trim()).map((v) => (v.rid ? { line: v.text, rid: v.rid } : v.text)),
      })),
      steps: f.steps.map((s) => ({ title: s.title, items: s.values.filter((v) => v.trim()) })),
      nutrition: f.nutOn ? { serving: f.serving, values: f.nut } : null,
    };
    try {
      const saved = id ? await api.put(`recipes/${id}`, body) : await api.post('recipes', body);
      await savePhotos(saved.id);
      await refresh((k) => k === 'recipes' || k === 'categories' || k.startsWith('recipes'));
      navigate(`/receitas/${saved.id}`);
    } catch (err) {
      setError(err.status === 401 ? 'Sua sessão expirou. Entre novamente.' : err.message || 'Não foi possível salvar.');
      setBusy(false);
    }
  }

  async function remove() {
    const yes = await confirm({
      title: 'Excluir esta receita?', message: 'Ela será apagada e não dá para desfazer.', confirmLabel: 'Excluir',
    });
    if (!yes) return;
    try {
      await api.del(`recipes/${id}`);
      forget(`recipes/${id}`);
      await refresh((k) => k.startsWith('recipes') || k === 'categories' || k === 'shopping');
      navigate('/');
    } catch {
      toast('Não foi possível excluir.');
    }
  }

  const hero = (
    <section className="wrap hero-simple">
      <p className="kicker">{id ? 'ajustando os detalhes' : 'anote'}</p>
      <h1 className="title">{id ? 'Editar receita' : 'Nova receita'}</h1>
    </section>
  );


  return (
    <Layout hero={hero}>
      {progress && createPortal(
        <div className="modal-backdrop upload-backdrop">
          <div className="upload-box" role="status">
            <p className="upload-title">Enviando {progress.count === 1 ? 'a foto' : `foto ${progress.index} de ${progress.count}`}…</p>
            <div className="upload-bar" role="progressbar" aria-label="Envio das fotos" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.pct}>
              <i style={{ width: `${progress.pct}%` }} />
            </div>
            <p className="upload-pct">{progress.pct}%</p>
          </div>
        </div>
      ,
        document.body,
      )}
      {cropping && <PhotoCropper source={cropping.source} initial={cropping.initial} onCancel={() => setCropping(null)} onConfirm={cropChosen} />}
      <form className="wrap page form" onSubmit={submit} noValidate>
        <div className="form-side">
          <div className="drop-area"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
            {photos.length === 0 ? (
              <label htmlFor="foto" className="drop">
                <CameraIcon />
                <span className="drop-title">Adicionar foto</span>
                <span>Clique ou arraste as imagens aqui. A primeira será a capa.</span>
              </label>
            ) : (
              <>
                <ul className="photo-grid">
                  {photos.map((p, i) => {
                    const label = p.file ? 'foto nova' : 'foto';
                    const src = p.file || p.cropDirty ? (p.file ? p.objUrl : p.original || p.url) : p.url;
                    return (
                      <li key={p.key} data-pkey={p.key} className={`ptile ${i === 0 ? 'cover' : ''} ${dragging === p.key ? 'dragging' : ''}`}
                        tabIndex={0} aria-label={`Foto ${i + 1}${i === 0 ? ' (capa)' : ''}. Arraste, ou use as setas, para mudar a ordem.`}
                        onPointerDown={(e) => startDrag(e, p.key)} onKeyDown={(e) => onTileKey(e, i)}>
                        {p.crop && (p.file || p.cropDirty)
                          ? <CroppedPreview src={src} crop={p.crop} alt={`Foto ${i + 1}`} />
                          : <img src={src} alt={`Foto ${i + 1}`} />}
                        {i === 0 && <span className="ptile-badge">Capa</span>}
                        <div className="ptile-actions">
                          <button type="button" className="icon-btn" aria-label={`Ajustar recorte da ${label} ${i + 1}`} title="Ajustar recorte"
                            onClick={() => setCropping({ source: p.file ? p.objUrl : p.original || p.url, initial: p.crop, fresh: null, key: p.key })}>
                            <PencilIcon />
                          </button>
                          <button type="button" className="icon-btn" aria-label={p.file ? `Descartar a ${label} ${i + 1}` : `Apagar a ${label} ${i + 1}`}
                            title={p.file ? 'Descartar foto nova' : 'Apagar foto'} onClick={() => removePhoto(p)}>
                            <TrashIcon />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {photos.length < MAX_PHOTOS && (
                    <li className="ptile ptile-add"><label htmlFor="foto"><UploadIcon /><span>+ Adicionar fotos</span></label></li>
                  )}
                </ul>
              </>
            )}
            <input id="foto" type="file" multiple className="sr-only"
              onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>
          <div className="field">
            <label htmlFor="categoria">Categoria</label>
            <select id="categoria" className="input" value={category} onChange={(e) => set({ category: e.target.value })}>
              {sortedCats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </div>
          <div className="two">
            <div className="field">
              <label htmlFor="tempo">Tempo de preparo</label>
              <input id="tempo" className="input" placeholder="ex: 40 min" value={f.time} maxLength={30} onChange={(e) => set({ time: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="porcoes">Rende</label>
              <input id="porcoes" className="input" placeholder="ex: 4 porções" value={f.serves} maxLength={40} onChange={(e) => set({ serves: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="dificuldade">Dificuldade</label>
            <select id="dificuldade" className="input" value={f.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
              <option>Fácil</option><option>Média</option><option>Difícil</option>
            </select>
          </div>
        </div>

        <div className="form-main">
          <div className="field">
            <label htmlFor="nome">Nome da receita</label>
            <input id="nome" className="input-name" placeholder="ex: Bolo de cenoura" value={f.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          </div>

          <div className="panel">
            <h2 className="h2 sm">Ingredientes</h2>
            <p className="hint">Separe em partes se precisar, como massa e cobertura. Ex: “2 xícaras de farinha”.</p>
            {f.sections.map((s, si) => (
              <div className="sec" key={si}>
                <label htmlFor={`parte${si}`} className="sr-only">Nome da parte {si + 1}</label>
                <input id={`parte${si}`} className="sec-title" placeholder="Nome da parte (ex: Massa)" value={s.title} maxLength={80}
                  onChange={(e) => setSection(si, { title: e.target.value })} />
                {s.values.map((v, ii) => (
                  <div className="ing" key={ii}>
                    <span aria-hidden="true">•</span>
                    <label htmlFor={`ing${si}_${ii}`} className="sr-only">Ingrediente {ii + 1}</label>
                    <input id={`ing${si}_${ii}`} className="input" value={v.text} maxLength={500}
                      placeholder={ii === 0 ? 'ex: 2 xícaras de farinha' : 'Próximo ingrediente'}
                      onChange={(e) => onIngredient(si, ii, { text: e.target.value })} onKeyDown={(e) => onEnter(e, si, ii)} />
                    {v.text && (
                      <button type="button" className={`link-btn ${v.rid ? 'on' : ''}`} title="Ligar a outra receita do site"
                        aria-label={`Ligar o ingrediente ${ii + 1} a uma receita`} aria-pressed={!!v.rid}
                        onClick={() => onIngredient(si, ii, { open: !v.open })}>
                        <LinkIcon size={18} />
                      </button>
                    )}
                    {v.text && (v.open || v.rid) && (
                      <select className="input link-select" aria-label={`Receita ligada ao ingrediente ${ii + 1}`} value={v.rid || ''}
                        onChange={(e) => onIngredient(si, ii, { rid: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">Sem link</option>
                        {linkable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            ))}
            <button type="button" className="text-btn" onClick={() => set({ sections: [...f.sections, blankSection()] })}>+ Nova parte</button>
          </div>

          <div className="panel">
            <h2 className="h2 sm">Modo de preparo</h2>
            <p className="hint">Escreva um passo por linha e aperte Enter para o próximo. Separe em partes se precisar, como recheio e massa.</p>
            {f.steps.map((sec, si) => (
              <div className="sec" key={si}>
                <label htmlFor={`parteP${si}`} className="sr-only">Nome da parte {si + 1} do preparo</label>
                <input id={`parteP${si}`} className="sec-title" placeholder="Nome da parte (ex: Recheio)" value={sec.title} maxLength={80}
                  onChange={(e) => setStepSection(si, { title: e.target.value })} />
                {sec.values.map((s, i) => (
                  <div className="step-row" key={i}>
                    <span className="num sm">{i + 1}</span>
                    <label htmlFor={`passo${si}_${i}`} className="sr-only">Passo {i + 1}</label>
                    <textarea id={`passo${si}_${i}`} rows={2} className="input" placeholder="Descreva o passo" value={s} maxLength={2000}
                      onChange={(e) => onStep(si, i, e.target.value)} onKeyDown={(e) => onStepEnter(e, si, i)} />
                  </div>
                ))}
              </div>
            ))}
            <button type="button" className="text-btn" onClick={() => set({ steps: [...f.steps, blankSteps()] })}>+ Nova parte</button>
          </div>

          <div className="panel">
            <label className="nut-toggle">
              <span>
                <span className="h2 sm block">Tabela nutricional</span>
                <span className="hint block">Opcional. Aparece na página da receita.</span>
              </span>
              <input type="checkbox" checked={f.nutOn} onChange={(e) => set({ nutOn: e.target.checked })} />
            </label>
            {f.nutOn && (
              <>
                <div className="field spaced">
                  <label htmlFor="nutPorcao">Porção</label>
                  <input id="nutPorcao" className="input" placeholder="ex: 1 fatia (80 g)" value={f.serving} maxLength={60} onChange={(e) => set({ serving: e.target.value })} />
                </div>
                <div className="nut-grid">
                  {NUTRITION.map((n) => (
                    <div className="field" key={n.key}>
                      <label htmlFor={`nut-${n.key}`}>{n.label}</label>
                      <div className="unit-input">
                        <input id={`nut-${n.key}`} inputMode="decimal" placeholder="0" value={f.nut[n.key] || ''}
                          onChange={(e) => set({ nut: { ...f.nut, [n.key]: e.target.value } })} />
                        <span>{n.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {error && <p className="error" role="alert">{error}</p>}
          <div className="form-actions">
            {id && <button type="button" className="pill danger" onClick={remove}>Excluir</button>}
            <span className="grow" />
            <Link to={id ? `/receitas/${id}` : '/'} className="pill light">Cancelar</Link>
            <button type="submit" className="pill dark big" disabled={busy}>{busy ? 'Salvando…' : 'Salvar receita'}</button>
          </div>
        </div>
      </form>
    </Layout>
  );
}
