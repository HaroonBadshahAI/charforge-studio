import React from 'react';
import { ArrowRight, Box, Film, Layers, Sparkles, UserCheck, Wrench } from 'lucide-react';

interface LandingPageProps {
  onOpenStudio: () => void;
  onTryDemo: () => void;
  onOpenToolbox: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenStudio,
  onTryDemo,
  onOpenToolbox,
}) => {
  return (
    <div>
      <section className="landing-hero">
        <img src="/brand-logo.png" alt="CharForge Studio brand mark" className="landing-logo" />
        <div className="brand-bar" aria-hidden="true">
          <i style={{ background: 'var(--brand-coral)' }} />
          <i style={{ background: 'var(--brand-teal)' }} />
          <i style={{ background: 'var(--brand-amber)' }} />
          <i style={{ background: 'var(--brand-blue)' }} />
        </div>
        <h2>Turn Images & Code into Animated 3D VRM Characters</h2>
        <p className="landing-sub">
          Upload Front, Back, and Side views (or generate art from code), auto-remove backgrounds, build a 3D mesh,
          auto-rig 17 humanoid bones, animate with CMU Motion Capture, and export VRM, GLB, BVH & 3D Video —{' '}
          <strong>100% in your browser at $0 cost</strong>.
        </p>

        <div className="landing-cta-row">
          <button type="button" className="primary" onClick={onOpenStudio}>
            Launch 3D Studio <ArrowRight size={18} />
          </button>
          <button type="button" className="teal-btn" onClick={onTryDemo}>
            <Sparkles size={17} /> Try Demo Character
          </button>
          <button type="button" onClick={onOpenToolbox}>
            <Wrench size={16} /> Picture Toolbox (8 Tools)
          </button>
        </div>
      </section>

      <section className="landing-steps" aria-label="How it works">
        <div className="landing-step-card">
          <div className="step-dot" style={{ background: 'var(--brand-coral)' }}>
            <Layers size={18} />
          </div>
          <h3>1. Multi-View Input</h3>
          <p>
            Upload Front, Back, Left & Right photos from phone or desktop — or create a character directly from SVG/JS/Python code.
          </p>
        </div>

        <div className="landing-step-card">
          <div className="step-dot" style={{ background: 'var(--brand-teal)' }}>
            <Box size={18} />
          </div>
          <h3>2. Auto Cutout & 3D Mesh</h3>
          <p>
            Backgrounds are removed automatically first. Side views carve real 3D depth with separate front & back textures.
          </p>
        </div>

        <div className="landing-step-card">
          <div className="step-dot" style={{ background: 'var(--brand-amber)' }}>
            <UserCheck size={18} />
          </div>
          <h3>3. One-Click Body Rig</h3>
          <p>
            17 VRM humanoid bones auto-place from your silhouette with draggable mirrored pins and smooth skinning weights.
          </p>
        </div>

        <div className="landing-step-card">
          <div className="step-dot" style={{ background: 'var(--brand-blue)' }}>
            <Film size={18} />
          </div>
          <h3>4. CMU Motion, VRM & Video</h3>
          <p>
            Play Walk, Run, Jump, Sit, Sleep, Dance or upload any CMU <code>.bvh</code>, then download <code>.vrm</code>, <code>.glb</code>, <code>.bvh</code>, or 3D video.
          </p>
        </div>
      </section>
    </div>
  );
};
