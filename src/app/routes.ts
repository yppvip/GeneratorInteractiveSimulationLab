export const labs = [
  { id: 'hydro', name: '水轮发电机', phase: '03', goal: '计算水力与轴功率，观察驱动和反向扭矩对转速的影响。', topics: ['水头与流量', '机械转矩', '转速响应'], icon: 'M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM9 15q0 2 3 3' },
  { id: 'sync', name: '同步发电机', phase: '04', goal: '改变极对数、转速与励磁，理解三相感应电动势的变化。', topics: ['转子磁场', '励磁与磁通', '三相电动势'], icon: 'M2 12C5-6 9 30 12 12S19 30 22 12' },
  { id: 'induction', name: '异步发电机', phase: '09', goal: '比较转子转速与同步转速，辨别电动和发电状态。', topics: ['旋转磁场', '转差率', '无功需求'], icon: 'M20 9a8 8 0 0 0-14-3L3 9m0-5v5h5M4 15a8 8 0 0 0 14 3l3-3m0 5v-5h-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0' },
  { id: 'compare', name: '发电机对比', phase: '09', goal: '在相同基准下对照同步机与异步机的转速、励磁和功率。', topics: ['机型差异', '双画面对比', '应用场景'], icon: 'M4 5h15l-4-4m5 18H5l4 4M6 15v-4m6 4V8m6 7v-5' },
  { id: 'wind', name: '风力发电', phase: '10', goal: '了解风轮、发电机和变流器之间的能量传递路径。', topics: ['风轮', '双馈异步机 DFIG', '永磁同步机 PMSG'], icon: 'M12 12v10m-2 0h4M12 10 10 3q3-3 3 7l8 4q1 3-9-2l-8 5q-2-2 8-7Z' },
];

export type Lab = (typeof labs)[number];

export const activeLabs = ['hydro', 'sync', 'induction', 'compare'];

export function resolveLab(hash: string) {
  return labs.find(lab => hash === '#/' + lab.id);
}
