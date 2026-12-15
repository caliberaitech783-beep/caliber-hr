import {useState} from 'react';
import {BriefcaseBusiness, ChartNoAxesCombined, GraduationCap} from 'lucide-react';
import {Records} from './Modules';
import Recruitment from './Recruitment';
import type {JoiningDraft} from './joiningDrafts';
import type {HRConfig} from './api';
import './payroll.css';

export const managementSections = [
  ['Recruitment Management', BriefcaseBusiness],
  ['Training and Development', GraduationCap],
  ['Performance Management', ChartNoAxesCombined],
] as const;

type Section = typeof managementSections[number][0] | 'Others';

export function isManagementSection(name: string): name is Section {
  return name === 'Others' || managementSections.some(([section]) => section === name);
}

type Props = {section: Section; config: HRConfig['modules']; grant: string; notice: (message: string) => void; actor?: string; onOpenJoining?: (draft: JoiningDraft) => void};

/* Recruitment Management (15 Dec 2026) is its own page (Recruitment.tsx); the earlier generic recruitment records stay
   under its Earlier records tab, so nothing saved there is lost. */
export default function ManagementModules({section, config, grant, notice, actor = '', onOpenJoining}: Props) {
  if (section === 'Recruitment Management') return <Recruitment grant={grant} actor={actor} notice={notice} onOpenJoining={onOpenJoining}
    earlier={<GenericModules section={section} config={config} grant={grant} notice={notice}/>}/>;
  return <GenericModules section={section} config={config} grant={grant} notice={notice}/>;
}

function GenericModules({section, config, grant, notice}: Props) {
  const items = Object.entries(config).filter(([, module]) => module.menu === section);
  const [selectedCategory, setCategory] = useState('');
  const categories = [...new Set(items.flatMap(([, module]) => module.category ? [module.category] : []))];
  const category = categories.includes(selectedCategory) ? selectedCategory : categories[0];
  const visible = category ? items.filter(([, module]) => module.category === category) : items;
  const [selected, setSelected] = useState('');
  const current = visible.find(([kind]) => kind === selected) ?? visible[0];
  if (!current) return <p role="status">Module configuration is unavailable. Refresh to retry.</p>;
  return <>
    <section className="data-card" aria-label={section}>
      {categories.length > 0 && <div className="payroll-workflows" role="group" aria-label="Others categories">
        {categories.map(name => <button type="button" key={name} aria-pressed={category === name}
          onClick={() => {setCategory(name); setSelected('');}}>{name}</button>)}
      </div>}
      <div className="payroll-workflows" role="group" aria-label={`${category || section} modules`}>
        {visible.map(([kind, module]) => <button type="button" key={kind} aria-pressed={current[0] === kind}
          onClick={() => setSelected(kind)}>{module.title}</button>)}
      </div>
    </section>
    <Records key={current[0]} grant={grant} kind={current[0]} module={current[1]} notice={notice}/>
  </>;
}
