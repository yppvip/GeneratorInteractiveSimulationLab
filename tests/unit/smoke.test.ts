import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { App } from '../../src/App';

test('在 Node 中渲染实验室入口及双语名称', () => {
  const html = renderToStaticMarkup(createElement(App));

  expect(html).toContain('<main>');
  expect(html).toContain('<h1>发电机原理交互式仿真实验室</h1>');
  expect(html).toContain('<p lang="en">Generator Interactive Simulation Lab</p>');
});
