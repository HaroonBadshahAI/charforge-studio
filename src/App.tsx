import { useEffect, useState } from 'react';
import { Box, Home, Moon, Sun, Wrench } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { GuidedWizard, type MultiViewSet } from './components/GuidedWizard';
import { PictureToolbox, type ToolboxTab } from './components/PictureToolbox';
import { createDemoMultiViews } from './engine/demoAssets';

function getSystemDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function getEffectiveDark(): boolean {
  const stored = localStorage.getItem('color-scheme');
  if (stored === 'dark') return true;
  if (stored === 'light') return false;
  return getSystemDark();
}

export default function App() {
  const [page, setPage] = useState<'landing' | 'studio' | 'toolbox'>('landing');
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>('code');
  const [views, setViews] = useState<MultiViewSet>({ front: null, back: null, left: null, right: null });
  const [characterName, setCharacterName] = useState('character');
  const [isDark, setIsDark] = useState<boolean>(() => getEffectiveDark());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const val = e.newValue ?? 'light dark';
        const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        if (meta) meta.content = val;
        setIsDark(getEffectiveDark());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleColorScheme = () => {
    const target = isDark ? 'light' : 'dark';
    const sys = getSystemDark() ? 'dark' : 'light';
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    try {
      if (target === sys) {
        localStorage.removeItem('color-scheme');
        if (meta) meta.content = 'light dark';
      } else {
        localStorage.setItem('color-scheme', target);
        if (meta) meta.content = target;
      }
    } catch {
      if (meta) meta.content = target;
    }
    setIsDark(target === 'dark');
  };

  const handleViewsChange = (next: MultiViewSet, name?: string) => {
    setViews(next);
    if (name) setCharacterName(name);
  };

  const handleTryDemo = () => {
    const demo = createDemoMultiViews();
    setViews({ front: demo.front, back: demo.back, left: demo.left, right: null });
    setCharacterName('demo-hero');
    setPage('studio');
  };

  return (
    <div>
      <header className="app-header">
        <div className="header-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={() => setPage('landing')}
            aria-label="Go to CharForge Studio home"
          >
            <img src="/brand-logo.png" alt="" className="brand-logo-img" />
            <div className="brand-text">
              <h1>CharForge Studio</h1>
              <span>0-Cost 3D · Auto-Rig · VRM · CMU Motion</span>
            </div>
          </button>

          {page !== 'landing' && (
            <div className="mode-switch" role="group" aria-label="Workspace navigation">
              <button
                type="button"
                aria-pressed={false}
                onClick={() => setPage('landing')}
              >
                <Home size={15} /> Home
              </button>
              <button
                type="button"
                aria-pressed={page === 'studio'}
                onClick={() => setPage('studio')}
              >
                <Box size={15} /> 3D Studio
              </button>
              <button
                type="button"
                aria-pressed={page === 'toolbox'}
                onClick={() => setPage('toolbox')}
              >
                <Wrench size={15} /> Toolbox (8)
              </button>
            </div>
          )}

          <div className="header-actions">
            <span className="badge-free">$0 Cost · Local</span>
            <button
              type="button"
              className="icon-btn"
              onClick={toggleColorScheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {isDark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-shell">
        {page === 'landing' && (
          <LandingPage
            onOpenStudio={() => setPage('studio')}
            onTryDemo={handleTryDemo}
            onOpenToolbox={() => {
              setToolboxTab('code');
              setPage('toolbox');
            }}
          />
        )}

        {page === 'studio' && (
          <GuidedWizard
            views={views}
            characterName={characterName}
            onViewsChange={handleViewsChange}
            onBackToHome={() => setPage('landing')}
          />
        )}

        {page === 'toolbox' && (
          <PictureToolbox
            sharedImage={views.front}
            sharedName={characterName}
            initialTab={toolboxTab}
            onImageChange={(canvas, name) => {
              setViews((prev) => ({ ...prev, front: canvas }));
              setCharacterName(name);
            }}
            onSendToWizard={(canvas, name) => {
              setViews((prev) => ({ ...prev, front: canvas }));
              setCharacterName(name);
              setPage('studio');
            }}
          />
        )}
      </main>
    </div>
  );
}
