import { labs, type Lab } from '../app/routes';
import { ControlsPreview } from './ControlsPreview';

export function LabLayout({ lab }: { lab: Lab }) {
  return (
    <>
      <a className="back" href="#/">← 返回首页</a>
      <nav className="tabs" aria-label="切换实验室">
        {labs.map(item => (
          <a key={item.id} href={'#/' + item.id} aria-current={item === lab ? 'page' : undefined}>
            {item.name}
          </a>
        ))}
      </nav>
      <section className="workspace">
        <small>预留入口 · 计划开放于 Phase {lab.phase}</small>
        <h1 id="lab-title" tabIndex={-1}>{lab.name}</h1>
        <p>{lab.goal}</p>
        <h2>学习主题</h2>
        <ul>{lab.topics.map(topic => <li key={topic}>{topic}</li>)}</ul>
        {lab.id === 'hydro' && <ControlsPreview />}
      </section>
    </>
  );
}
