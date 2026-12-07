import * as React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '@/components/feedback/StateViews';
import { GlassSegmentedControl } from '@/components/liquid-glass/GlassSegmentedControl';
import { formatShortTimeVi, formatTimestampVi } from '@/lib/format';
import type { ReadingItem, ReferenceRanges } from '@/types/aquarium';

export type TimeRangeKey = '1h' | '24h' | '7d';

export function TimeRangeSelector({
  value,
  onChange,
}: {
  value: TimeRangeKey;
  onChange: (next: TimeRangeKey) => void;
}) {
  return (
    <GlassSegmentedControl<TimeRangeKey>
      ariaLabel="Chọn khoảng thời gian"
      value={value}
      onChange={onChange}
      options={[
        { value: '1h', label: '1 giờ' },
        { value: '24h', label: '24 giờ' },
        { value: '7d', label: '7 ngày' },
      ]}
    />
  );
}

interface ChartPoint {
  ts: number;
  timeLabel: string;
  fullTime: string;
  temperature: number | null;
  ph: number | null;
  timeUnverified: boolean;
}

function buildChartPoints(items: ReadingItem[]): ChartPoint[] {
  return items.map((item) => {
    const iso = item.measured_at ?? item.received_at;
    const ts = Date.parse(iso);
    return {
      ts: Number.isNaN(ts) ? 0 : ts,
      timeLabel: formatShortTimeVi(iso),
      fullTime: formatTimestampVi(iso),
      temperature:
        item.temperature.status === 'ok' && item.temperature.value !== null
          ? item.temperature.value
          : null,
      ph: item.ph.status === 'ok' && item.ph.value !== null ? item.ph.value : null,
      timeUnverified: !item.measured_at,
    };
  });
}

export interface HistoricalSensorChartProps {
  items: ReadingItem[];
  metric: 'temperature' | 'ph';
  ranges: ReferenceRanges;
  height?: number;
}

export function HistoricalSensorChart({
  items,
  metric,
  ranges,
  height = 240,
}: HistoricalSensorChartProps) {
  const data = React.useMemo(() => buildChartPoints(items), [items]);

  if (data.length === 0) {
    return (
      <EmptyState
        title="Chưa có dữ liệu lịch sử"
        description="Không có bản ghi cảm biến trong khoảng thời gian đã chọn."
      />
    );
  }

  const isTemp = metric === 'temperature';
  const strokeColor = isTemp ? 'var(--chart-temp)' : 'var(--chart-ph)';
  const refMin = isTemp ? ranges.tempMin : ranges.phMin;
  const refMax = isTemp ? ranges.tempMax : ranges.phMax;
  const domain: [number, number] = isTemp ? [18, 34] : [4.5, 9.5];
  const unit = isTemp ? '°C' : 'pH';

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis
            dataKey="timeLabel"
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={{ stroke: '#E2E8F0' }}
            minTickGap={24}
          />
          <YAxis
            domain={domain}
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <ReferenceArea
            y1={refMin}
            y2={refMax}
            fill="#74ADA3"
            fillOpacity={0.14}
            ifOverflow="extendDomain"
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload || payload.length === 0) return null;
              const point = payload[0]?.payload as ChartPoint | undefined;
              if (!point) return null;
              const val = isTemp ? point.temperature : point.ph;
              return (
                <div className="rounded-lg border border-[var(--border-default)] bg-white px-3 py-2 text-xs shadow-sm">
                  <div className="font-measurement text-[var(--text-muted)]">
                    {point.fullTime}
                    {point.timeUnverified ? ' (ước lượng)' : ''}
                  </div>
                  <div className="mt-1 font-measurement text-sm font-semibold text-[var(--text-primary)]">
                    {val !== null ? `${isTemp ? val.toFixed(1) : val.toFixed(2)} ${unit}` : 'Không có dữ liệu hợp lệ'}
                  </div>
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey={metric}
            stroke={strokeColor}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: strokeColor }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
