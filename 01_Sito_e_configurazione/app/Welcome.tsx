'use client';
import {FilePlus2, FolderOpen, Upload} from 'lucide-react';
import './welcome.css';

type Props = {
  busy: boolean;
  onNew: () => void;
  onOpen: () => void;
  onImport: () => void;
};

export default function Welcome({busy, onNew, onOpen, onImport}: Props) {
  return <section className="welcome" aria-labelledby="welcome-title">
    <div className="welcome-intro">
      <span className="welcome-brand">Engreen Energy Studio</span>
      <h1 id="welcome-title">Start with a project</h1>
      <p>Create a base case or choose a saved project to continue your work.</p>
    </div>

    <div className="welcome-choices">
      <button type="button" className="welcome-choice welcome-choice-new" disabled={busy} onClick={onNew}>
        <span className="welcome-choice-icon" aria-hidden="true"><FilePlus2 size={26} strokeWidth={1.7}/></span>
        <span className="welcome-choice-content"><strong>New project</strong><span>Set up your demand, equipment and costs to build a base case.</span></span>
      </button>
      <button type="button" className="welcome-choice" disabled={busy} onClick={onOpen}>
        <span className="welcome-choice-icon" aria-hidden="true"><FolderOpen size={26} strokeWidth={1.7}/></span>
        <span className="welcome-choice-content"><strong>Open saved project</strong><span>See the projects available in this browser and choose one to reopen.</span></span>
      </button>
    </div>

    <div className="welcome-import">
      <div><h2>Already have a project file?</h2><p>Import a saved JSON project or an Excel workbook.</p></div>
      <button type="button" disabled={busy} onClick={onImport}><Upload size={18} aria-hidden="true"/>Import project file</button>
    </div>

    <section className="welcome-path" aria-labelledby="welcome-path-title">
      <h2 id="welcome-path-title">What happens next</h2>
      <div className="welcome-path-items">
        <div><h3>Configure a base case</h3><p>Define the load, available resources and project assumptions.</p></div>
        <div><h3>Simulate or optimize</h3><p>Test your chosen sizes or search for a suitable system design.</p></div>
        <div><h3>Explore scenarios and results</h3><p>Review the outcome, compare alternatives and export your results.</p></div>
      </div>
    </section>

    <p className="welcome-storage">Drafts and saved versions are kept in this browser. A saved project reopens only when you choose it.</p>
  </section>;
}
