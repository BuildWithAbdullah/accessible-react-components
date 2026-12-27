/**
 * The live gallery.
 *
 * Every pair is mounted twice on the page: the version that usually ships and
 * the corrected one, side by side, so anyone can press the keys and feel the
 * difference. The Run buttons then mount fresh copies off screen and run the
 * same behavioural audits the test suite runs in jsdom, here in a real
 * browser, and show every verdict with the reason it gave.
 *
 * The audits are imported unchanged from audit/. Nothing on this page
 * restates what they check.
 */
import { StrictMode, createElement, useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { auditsFor, COMPONENTS } from '../audit/index.mjs';
import { makeContext } from '../audit/ctx.mjs';
import { FIXTURES } from '../test/_fixtures.mjs';
import { FINDINGS } from '../audit/findings.mjs';

type Audit = { id: string; component: string; requirement: string; proves: string; doesNotProve: string; run: (ctx: unknown) => Promise<void> };
type Verdict = { ok: boolean; finding?: string; detail?: string };
type Row = { audit: Audit; shipped?: Verdict; corrected?: Verdict };
type Fixture = { pass: ComponentType<any>; fail: ComponentType<any>; failProps?: object } & Record<string, unknown>;

const META: Record<string, { title: string; pattern: string; shipped: string; keys: string[]; source: string }> = {
  dialog: {
    title: 'Dialog',
    pattern: 'Dialog (Modal)',
    shipped: 'A styled overlay with no role. Focus stays on the button behind it, Tab walks out into the page, Escape does nothing, and Close is a div.',
    keys: ['Tab', 'Shift Tab', 'Escape'],
    source: 'dialog',
  },
  disclosure: {
    title: 'Disclosure',
    pattern: 'Disclosure (Show/Hide)',
    shipped: 'A div with a click handler and a chevron. The region collapses to zero height, so the link inside is invisible and still in the tab order.',
    keys: ['Tab', 'Enter', 'Space'],
    source: 'disclosure',
  },
  tabs: {
    title: 'Tabs',
    pattern: 'Tabs',
    shipped: 'Three divs with click handlers and tabindex 0, so three tabs are three tab stops and twelve tabs would be twelve.',
    keys: ['Tab', 'Left', 'Right', 'Home', 'End'],
    source: 'tabs',
  },
  combobox: {
    title: 'Combobox',
    pattern: 'Combobox (list autocomplete)',
    shipped: 'A text field with a filtered list under it. No combobox role, no expanded state, and choosing works by mouse only.',
    keys: ['Type', 'Down', 'Up', 'Enter', 'Escape'],
    source: 'combobox',
  },
  'menu-button': {
    title: 'Menu button',
    pattern: 'Menu Button',
    shipped: 'A button that reveals a panel of links. Nothing says it opens a menu, focus never moves into it, and Escape does nothing.',
    keys: ['Enter', 'Down', 'Up', 'Home', 'End', 'Escape'],
    source: 'menu-button',
  },
  toast: {
    title: 'Toast',
    pattern: 'Alert and Status (live regions)',
    shipped: 'An alert created in the same render as its message, so there is no region for assistive technology to watch. It also steals focus, vanishes after two seconds and has an unlabelled close glyph.',
    keys: ['Enter', 'Tab'],
    source: 'toast',
  },
};

const REPO = 'https://github.com/BuildWithAbdullah/accessible-react-components';

// React's own act() only exists in development builds. In a real browser an
// update caused by a dispatched event commits synchronously, and the timers and
// frames below let effects, focus moves and the toast's region settle before the
// audit looks.
async function act(callback: () => unknown | Promise<unknown>) {
  await callback();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

let rootSeq = 0;

async function runAudit(audit: Audit, Component: ComponentType<any>, fixture: Fixture, props: object): Promise<Verdict> {
  const host = document.createElement('div');
  host.className = 'audit-host';
  document.body.appendChild(host);
  const root = createRoot(host, { identifierPrefix: `audit${rootSeq++}-` });
  try {
    await act(() => root.render(createElement(Component, props)));
    await audit.run(makeContext({ act, win: window, host, fixture }));
    return { ok: true };
  } catch (error) {
    const e = error as { finding?: string; detail?: string; message?: string };
    return { ok: false, finding: e.finding ?? 'ERROR', detail: e.detail ?? e.message ?? String(error) };
  } finally {
    await act(() => root.unmount());
    host.remove();
  }
}

function announce(text: string) {
  const live = document.getElementById('announce');
  if (live) live.textContent = text;
}

function Key({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

function Stage({ label, tone, Component, props, note }: { label: string; tone: 'shipped' | 'corrected'; Component: ComponentType<any>; props: object; note: string }) {
  // Links in the examples point at pages that do not exist here.
  const stop = (event: React.MouseEvent) => {
    const a = (event.target as HTMLElement).closest('a');
    if (a) event.preventDefault();
  };
  return (
    <div className={`stage stage-${tone}`} role="group" aria-label={`${label} version`}>
      <div className="stage-head">
        <span className={`badge badge-${tone}`}>{label}</span>
        <span className="stage-note">{note}</span>
      </div>
      <div className="stage-body" onClickCapture={stop}>
        <Component {...props} />
      </div>
    </div>
  );
}

function Mark({ verdict, expectOk }: { verdict?: Verdict; expectOk: boolean }) {
  if (!verdict) return <span className="mark mark-idle">Not run</span>;
  const good = verdict.ok === expectOk;
  return (
    <span className={`mark ${verdict.ok ? 'mark-pass' : 'mark-fail'} ${good ? '' : 'mark-unexpected'}`}>
      {verdict.ok ? 'Passes' : 'Fails'}
      {!good ? ' (unexpected)' : ''}
    </span>
  );
}

function Pair({ id, register }: { id: string; register: (id: string, run: () => Promise<Row[]>) => void }) {
  const meta = META[id]!;
  const fixture = (FIXTURES as Record<string, Fixture>)[id]!;
  const audits = auditsFor(id) as Audit[];
  const [rows, setRows] = useState<Row[]>(audits.map((audit) => ({ audit })));
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const run = useCallback(async () => {
    setRunning(true);
    // The live copies use fixed ids, so they come off the page while their
    // twins are audited, and go back afterwards.
    setLive(false);
    await act(() => {});
    const out: Row[] = [];
    for (const audit of audits) {
      const shipped = await runAudit(audit, fixture.fail, fixture, fixture.failProps ?? {});
      const corrected = await runAudit(audit, fixture.pass, fixture, {});
      out.push({ audit, shipped, corrected });
      setRows([...out, ...audits.slice(out.length).map((a) => ({ audit: a }))]);
    }
    setLive(true);
    setRunning(false);
    const caught = out.filter((r) => r.shipped && !r.shipped.ok).length;
    const passed = out.filter((r) => r.corrected?.ok).length;
    announce(`${meta.title}: ${passed} of ${out.length} audits pass on the corrected version, and ${caught} of ${out.length} fail on the version that usually ships.`);
    return out;
  }, [audits, fixture, meta.title]);

  useEffect(() => register(id, run), [id, register, run]);

  const done = rows.every((r) => r.shipped && r.corrected);
  const caught = rows.filter((r) => r.shipped && !r.shipped.ok).length;
  const passed = rows.filter((r) => r.corrected?.ok).length;

  return (
    <section className="pair" id={id} aria-labelledby={`h-${id}`}>
      <div className="pair-head">
        <div>
          <p className="eyebrow">ARIA pattern: {meta.pattern}</p>
          <h2 id={`h-${id}`}>{meta.title}</h2>
          <p className="defect"><strong>As it usually ships:</strong> {meta.shipped}</p>
        </div>
        <div className="pair-actions">
          <button type="button" className="run" onClick={run} disabled={running} aria-describedby={`count-${id}`}>
            {running ? 'Running' : done ? 'Run again' : `Run the ${audits.length} audits`}
          </button>
          <span className="count" id={`count-${id}`}>
            {done ? `${passed}/${audits.length} pass corrected · ${caught}/${audits.length} caught on shipped` : `${audits.length} audits, each run on both versions`}
          </span>
        </div>
      </div>

      <div className="stages">
        {live ? (
          <>
            <Stage label="As it usually ships" tone="shipped" Component={fixture.fail} props={{}} note="Looks finished. Try it with the keyboard." />
            <Stage label="Corrected" tone="corrected" Component={fixture.pass} props={{}} note="Same job, built to the pattern." />
          </>
        ) : (
          <p className="stage-paused">The live versions are off the page while their copies are audited.</p>
        )}
      </div>

      <p className="keys">
        <span>Keys to try:</span> {meta.keys.map((k) => <Key key={k}>{k}</Key>)}
        <a className="src" href={`${REPO}/tree/main/examples/${meta.source}`}>Source of both versions</a>
      </p>

      <ul className="audits">
        {rows.map(({ audit, shipped, corrected }) => {
          const expanded = open === audit.id;
          return (
            <li key={audit.id} className="audit">
              <button type="button" className="audit-row" aria-expanded={expanded} aria-controls={`d-${audit.id}`} onClick={() => setOpen(expanded ? null : audit.id)}>
                <span className="req">{audit.requirement}</span>
                <span className="cell"><span className="cell-label">Shipped</span><Mark verdict={shipped} expectOk={false} /></span>
                <span className="cell"><span className="cell-label">Corrected</span><Mark verdict={corrected} expectOk={true} /></span>
              </button>
              <div className="audit-detail" id={`d-${audit.id}`} hidden={!expanded}>
                {shipped && !shipped.ok ? (
                  <p className="why"><code>{shipped.finding}</code> {shipped.detail}</p>
                ) : null}
                {corrected && !corrected.ok ? (
                  <p className="why why-bad"><code>{corrected.finding}</code> {corrected.detail}</p>
                ) : null}
                <p><strong>Proves:</strong> {audit.proves}</p>
                <p><strong>Does not prove:</strong> {audit.doesNotProve}</p>
                <p className="audit-id"><code>{audit.id}</code></p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function App() {
  const runners = useRef(new Map<string, () => Promise<Row[]>>());
  const register = useCallback((id: string, run: () => Promise<Row[]>) => {
    runners.current.set(id, run);
  }, []);
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');
  const [summary, setSummary] = useState<{ audits: number; caught: number; passed: number; ms: number } | null>(null);
  const total = (COMPONENTS as string[]).reduce((n, c) => n + auditsFor(c).length, 0);

  const runAll = async () => {
    setState('running');
    const start = performance.now();
    let caught = 0, passed = 0, audits = 0;
    for (const id of COMPONENTS as string[]) {
      document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const rows = await runners.current.get(id)!();
      audits += rows.length;
      caught += rows.filter((r) => r.shipped && !r.shipped.ok).length;
      passed += rows.filter((r) => r.corrected?.ok).length;
    }
    const ms = Math.round(performance.now() - start);
    setSummary({ audits, caught, passed, ms });
    setState('done');
    announce(`All done. ${passed} of ${audits} audits pass on the corrected components, and ${caught} of ${audits} catch the version that usually ships.`);
    document.getElementById('summary')?.focus();
  };

  return (
    <>
      <header className="hero">
        <p className="brand"><b aria-hidden="true">W</b> BuildWithAbdullah · Webwright Labs</p>
        <h1>Accessible React Components</h1>
        <p className="lede">Six ARIA patterns, each shown the way it usually ships and the way it should. Use the keyboard on both, then run the same {total} behavioural audits the test suite runs, live in your browser.</p>
        <div className="hero-actions">
          <button type="button" className="run run-all" onClick={runAll} disabled={state === 'running'}>
            {state === 'running' ? 'Running every audit' : state === 'done' ? 'Run every audit again' : `Run all ${total} audits on both versions`}
          </button>
          <a className="ghost" href={REPO}>View on GitHub</a>
        </div>
        <ul className="stats" aria-label="What is in the repository">
          <li><b>6</b> components</li>
          <li><b>{total}</b> behavioural audits</li>
          <li><b>{FINDINGS.length}</b> catalogued findings</li>
          <li><b>2</b> versions of each, side by side</li>
        </ul>
        <nav aria-label="Components">
          <ul className="jump">
            {(COMPONENTS as string[]).map((id) => <li key={id}><a href={`#${id}`}>{META[id]!.title}</a></li>)}
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {summary ? (
          <div className="summary" id="summary" tabIndex={-1} role="region" aria-label="Results">
            <p><b>{summary.passed}/{summary.audits}</b> pass on the corrected components</p>
            <p><b>{summary.caught}/{summary.audits}</b> catch the version that usually ships</p>
            <p><b>{(summary.ms / 1000).toFixed(1)} s</b> for {summary.audits * 2} mounted runs in this browser</p>
          </div>
        ) : null}
        {(COMPONENTS as string[]).map((id) => <Pair key={id} id={id} register={register} />)}
        <section className="limits" aria-labelledby="h-limits">
          <h2 id="h-limits">What a green run does not mean</h2>
          <p>These audits mount each component, press keys and read what happened. They prove the keyboard contract and the states that are exposed. They do not prove how a particular screen reader announces it, and they cannot judge wording, colour or layout. The repository lists every such limit, each with a test on both sides.</p>
          <p><a href={`${REPO}/blob/main/docs/01-limits.md`}>Read the declared limits</a></p>
        </section>
      </main>
      <footer>
        <p>Built by Abdullah Shabbir at <a href="https://webwrightlabs.com">Webwright Labs</a>, an AI and web engineering studio. Accessible, fast and secure websites.</p>
        <p><a href={REPO}>Source on GitHub</a> · MIT licence</p>
      </footer>
      <div id="announce" className="sr" aria-live="polite" aria-atomic="true"></div>
    </>
  );
}

createRoot(document.getElementById('app')!, { identifierPrefix: 'page-' }).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
