import { useEffect, useState } from 'react';
import { Box, Moon, Sun, Wrench } from 'lucide-react';
import { GuidedWizard } from './components/GuidedWizard';
import { PictureToolbox, type ToolboxTab } from './components/PictureToolbox';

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
  const [mode, setMode] = useState<'wizard' | 'toolbox'>('wizard');
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>('code');
  const [sharedImage, setSharedImage] = useState<HTMLCanvasElement | null>(null);
  const [sharedName, setSharedName] = useState('character');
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

  const handleImageChange = (canvas: HTMLCanvasElement, name: string) => {
    setSharedImage(canvas);
    setSharedName(name);
  };

  const handleSendToWizard = (canvas: HTMLCanvasElement, name: string) => {
    setSharedImage(canvas);
    setSharedName(name);
    setMode('wizard');
  };

  return (
    <div>
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              CF
            </div>
            <div className="brand-text">
              <h1>CharForge Studio</h1>
              <span>Code & Image → 3D · Auto-Rig · VRM · CMU Motion · Video</span>
            </div>
          </div>

          <div className="mode-switch" role="group" aria-label="Workspace mode">
            <button
              type="button"
              aria-pressed={mode === 'wizard'}
              onClick={() => setMode('wizard')}
            >
              <Box size={16} /> Create 3D (Step-by-Step)
            </button>
            <button
              type="button"
              aria-pressed={mode === 'toolbox'}
              onClick={() => setMode('toolbox')}
            >
              <Wrench size={16} /> Picture Toolbox (8)
            </button>
          </div>

          <div className="header-actions">
            <span className="badge-free">$0 Cost · 100% In-Browser</span>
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
        {mode === 'wizard' ? (
          <GuidedWizard
            sharedImage={sharedImage}
            sharedName={sharedName}
            onImageChange={handleImageChange}
            onOpenCutoutToolbox={() => {
              setToolboxTab('cutout');
              setMode('toolbox');
            }}
          />
        ) : (
          <PictureToolbox
            sharedImage={sharedImage}
            sharedName={sharedName}
            initialTab={toolboxTab}
            onImageChange={handleImageChange}
            onSendToWizard={handleSendToWizard}
          />
        )}
      </main>
    </div>
  );
}
