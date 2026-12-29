import { windScenes, type WindScene } from '../../app/routes';
import './wind.css';

export function WindLab({ scene }: { scene: WindScene }) {
  const { capabilities, version } = scene;
  return (
    <section className="wind-lab" aria-label="风电方案">
      <nav className="tabs" aria-label="风电分支">
        {windScenes.map(item => (
          <a key={item.id} href={'#/wind/' + item.id} aria-current={item.id === scene.id ? 'page' : undefined}>
            {item.name}
          </a>
        ))}
      </nav>
      <article aria-labelledby="wind-title">
        <h2 id="wind-title" tabIndex={-1}>{scene.name}</h2>
        <p className="wind-status">Phase 10 · 接口预留 · 方案版本 {version} · {capabilities.simulation ? '可运行' : '仿真未开放'}</p>
        <p>{scene.description}</p>
        <h3>计划端口</h3>
        <ul>
          {capabilities.ports.map(port => <li key={port}>{port}</li>)}
        </ul>
        <h3>模型边界</h3>
        <p>{scene.boundary} 运行算例需另行立项。</p>
      </article>
    </section>
  );
}
