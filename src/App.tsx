import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Home } from './app/Home';
import { resolveLab } from './app/routes';
import { LabLayout } from './labs/LabLayout';
import { RecordCompare } from './labs/RecordCompare';
import './app/style.css';

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function App() {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => '');
  const lab = resolveLab(hash);
  const records = hash === '#/records';
  const guide = useRef<HTMLDialogElement>(null);
  const page = records ? 'records' : lab?.id;
  const previous = useRef({ page, hash });

  useEffect(() => {
    document.title = (records ? '实验记录' : lab?.name ?? '发电机原理交互式仿真实验室') + ' · GIS Lab';
    if (previous.current.page !== page) {
      guide.current?.close();
      const target = records ? 'records-title' : lab ? 'lab-title' : 'entry-' + previous.current.page;
      document.getElementById(target)?.focus();
      if (page) window.scrollTo(0, 0);
    } else if (page === 'wind' && previous.current.hash !== hash) {
      document.getElementById('wind-title')?.focus();
    }
    previous.current = { page, hash };
  }, [lab, records, page, hash]);

  return (
    <>
      <header>
        <nav aria-label="主导航">
          <a className="brand" href="#/">
            <svg aria-hidden="true" viewBox="0 0 36 36">
              <rect width="36" height="36" rx="10" fill="#007e77" />
              <path d="M5 19Q9 5 15 18T25 18L31 11" fill="none" stroke="white" strokeWidth="3" />
            </svg>
            GIS Lab
          </a>
          <a href="#/" aria-current={lab || records ? undefined : 'page'}>实验室首页</a>
          <a id="entry-records" href="#/records" aria-current={records ? 'page' : undefined}>实验记录</a>
          <button onClick={() => guide.current?.showModal()}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14" /></svg>
            使用指南
          </button>
        </nav>
      </header>
      <main>{records ? <RecordCompare /> : lab ? <LabLayout lab={lab} /> : <Home />}</main>
      <dialog ref={guide} aria-labelledby="guide-title">
        <h2 id="guide-title">使用指南</h2>
        <p>从首页选择实验室。建议先了解水轮机的机械能转换，再学习同步发电和异步发电。风力发电页提供风轮、双馈异步机和永磁同步机的接口方案。</p>
        <p>水轮发电机提供水力计算和独立转子实验。同步发电机提供空载、恒速带载、孤网、并网和动态控制实验。异步发电机可调节转速，观察转子与旋转磁场的相对运动。可用 Tab 选择入口，按 Enter 进入，用浏览器后退键返回。</p>
        <form method="dialog"><button>关闭</button></form>
      </dialog>
    </>
  );
}
