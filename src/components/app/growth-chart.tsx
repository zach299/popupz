"use client";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function GrowthChart({ data }: { data: { day: string; subscribers: number; submits: number }[] }) {
  const series = data.reduce<{ day: string; New: number; Total: number }[]>((acc, d) => {
    const prev = acc.at(-1)?.Total ?? 0;
    acc.push({ day: d.day.slice(5), New: d.subscribers, Total: prev + d.subscribers });
    return acc;
  }, []);
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer>
        <AreaChart data={series} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="g" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#e4572e" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#e4572e" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#ede9e2" vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} stroke="#8a857a" interval="preserveStartEnd" minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="#8a857a" allowDecimals={false} />
          <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e7e3dc", fontSize: 12 }} />
          <Area type="monotone" dataKey="New" stroke="#e4572e" strokeWidth={2} fill="url(#g)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
