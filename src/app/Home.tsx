import { activeLabs, labs } from './routes';

export function Home() {
  return (
    <>
      <section className="hero">
        <p lang="en">Generator Interactive Simulation Lab</p>
        <h1>发电机原理交互式仿真实验室</h1>
        <p>从水能转换到三相电气输出，探索发电机的工作原理。</p>
        <a className="primary" href="#/hydro">探索水轮发电机 <span aria-hidden="true">→</span></a>
      </section>
      <h2 className="sectionTitle">实验室导航</h2>
      <nav className="cards" aria-label="实验室导航">
        {labs.map(lab => (
          <a key={lab.id} id={'entry-' + lab.id} href={'#/' + lab.id}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d={lab.icon} /></svg>
            <strong>{lab.name}</strong>
            <p>{lab.goal}</p>
            <small>{activeLabs.includes(lab.id) ? '进入实验' : '计划开放 · Phase ' + lab.phase}<span aria-hidden="true">→</span></small>
          </a>
        ))}
      </nav>
    </>
  );
}
