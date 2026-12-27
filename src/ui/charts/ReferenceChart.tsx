import { useEffect, useRef } from 'react';
import { init, use, type EChartsType } from 'echarts/core';
import { LineChart, type LineSeriesOption } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { Coordinate } from './capability';

use([LineChart, GridComponent, CanvasRenderer]);

export interface Reference {
  x: Coordinate;
  y: Coordinate;
  series: LineSeriesOption[];
}

export function ReferenceChart({ label, reference, point, onProbe }: {
  label: string;
  reference: Reference;
  point: Coordinate;
  onProbe: (coordinate: Coordinate | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType | null>(null);
  useEffect(() => {
    const instance = init(host.current!, undefined, { renderer: 'canvas' });
    chart.current = instance;
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(host.current!);
    return () => {
      resize.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    const axis = ([min, max]: Coordinate) => ({
      type: 'value', min, max, splitNumber: 5, axisLabel: { hideOverlap: true, formatter: (v: number) => +v.toPrecision(3) },
    });
    chart.current?.setOption({
      animation: false,
      grid: { left: 54, right: 18, top: 18, bottom: 54 },
      xAxis: axis(reference.x), yAxis: axis(reference.y),
      series: reference.series,
    }, { notMerge: true });
  }, [reference]);
  useEffect(() => {
    chart.current?.setOption({
      series: [{
        id: 'live', type: 'line', data: [point], symbol: 'circle', symbolSize: 12,
        itemStyle: { color: '#db621c', borderColor: '#fff', borderWidth: 2 }, z: 5,
      }],
    });
  }, [reference, point]);
  return (
    <div className="reference-chart" ref={host} role="img" aria-label={label} data-x={point[0]} data-y={point[1]}
      onPointerMove={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const pixel = [event.clientX - rect.left, event.clientY - rect.top];
        const instance = chart.current!;
        onProbe(instance.containPixel({ gridIndex: 0 }, pixel)
          ? instance.convertFromPixel({ gridIndex: 0 }, pixel) as Coordinate : null);
      }}
      onPointerLeave={() => onProbe(null)} />
  );
}
