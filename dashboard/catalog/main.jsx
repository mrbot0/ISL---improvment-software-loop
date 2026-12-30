import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import Tips from '../src/components/Tips.jsx';
import { ToastProvider } from '../src/components/Toast.jsx';
import '../src/index.css';
import { letGo } from '../src/unsaved.js';
import { ANSWERS, NOW, PIECES } from './pieces.jsx';

/**
 * The catalogue: `npm run catalog`, then http://localhost:5273/catalog.html
 *
 * `?theme=light` changes the colours. `#buttons/ready` shows one state alone, which is how `tools/catalog.mjs`
 * photographs them.
 */
Date.now = () => NOW;
// There is no server here: a piece that asks for something gets the same answer every time, at once.
window.fetch = async (url) => {
  const answer = ANSWERS[new URL(url, location.href).pathname];
  return Response.json(answer ?? { error: 'The catalogue has no server' }, { status: answer ? 200 : 404 });
};
window.PIECES = PIECES.map((p) => ({ id: p.id, title: p.title, over: !!p.over, states: Object.keys(p.states) }));
const themeOf = () => new URLSearchParams(location.search).get('theme') || 'dark';
const setTheme = (t) => { document.documentElement.setAttribute('data-theme', t); document.documentElement.classList.toggle('dark', t === 'dark'); };
window.setTheme = setTheme;
window.letGo = letGo; // the forms with something in them are examples: going to another piece loses nothing
setTheme(themeOf());

const State = ({ piece, name }) => <ToastProvider key={`${piece.id}/${name}`}>{piece.states[name]()}</ToastProvider>;

function Catalogue() {
  const [at, setAt] = useState(location.hash);
  useEffect(() => { const go = () => setAt(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const [id, name] = decodeURIComponent(at.slice(1)).split('/');
  const one = name && PIECES.find((p) => p.id === id);
  if (one) return <main data-state={`${id}/${name}`} className={one.over ? 'min-h-[30rem] p-4' : 'p-4'}><State piece={one} name={name} /></main>;
  const other = themeOf() === 'dark' ? 'light' : 'dark';
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <h1 className="page-title">Catalogue of the components <a className="ml-2 text-body font-normal text-info underline" href={`?theme=${other}`}>in the {other} theme</a></h1>
      {PIECES.map((p) => (
        <section key={p.id} aria-labelledby={p.id}>
          <h2 id={p.id} className="page-title">{p.title} <code className="ml-2 font-mono text-note font-normal text-slate-500">{p.from}</code></h2>
          <div className="mt-3 space-y-6">
            {Object.keys(p.states).map((s) => (
              <div key={s}>
                <p className="mb-1.5 text-note text-slate-400"><a className="hover:underline" onClick={() => letGo()} href={`#${p.id}/${encodeURIComponent(s)}`}>{s}</a></p>
                {p.over ? <iframe title={`${p.title}: ${s}`} src={`?theme=${themeOf()}#${p.id}/${encodeURIComponent(s)}`} className="h-96 w-full rounded-lg border border-ink-800" /> : <State piece={p} name={s} />}
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
createRoot(document.getElementById('root')).render(<><Catalogue /><Tips /></>);
