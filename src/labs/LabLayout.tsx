import { labs, type Lab, type WindScene } from '../app/routes';
import { HydroLab } from './hydro/HydroLab';
import { SyncLab } from './sync/SyncLab';
import { InductionLab } from './induction/InductionLab';
import { MachineCompare } from './compare/MachineCompare';
import { WindLab } from './wind/WindLab';

const workbenches = { hydro: HydroLab, sync: SyncLab, induction: InductionLab, compare: MachineCompare };

export function LabLayout({ lab }: { lab: Lab & { scene?: WindScene } }) {
  const Workbench = workbenches[lab.id as keyof typeof workbenches];
  return (
    <>
      <a className="back" href="#/">← 返回首页</a>
      <nav className="tabs" aria-label="切换实验室">
        {labs.map(item => (
          <a key={item.id} href={'#/' + item.id} aria-current={item.id === lab.id ? 'page' : undefined}>
            {item.name}
          </a>
        ))}
      </nav>
      <section className="workspace">
        <h1 id="lab-title" tabIndex={-1}>{lab.name}</h1>
        {lab.scene ? <WindLab scene={lab.scene} /> : <Workbench />}
      </section>
    </>
  );
}
