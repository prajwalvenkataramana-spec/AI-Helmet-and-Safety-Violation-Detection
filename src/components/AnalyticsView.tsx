import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { DashboardMetrics } from '../types';

interface AnalyticsViewProps {
  metrics: DashboardMetrics | null;
}

const COLORS = ['#DC2626', '#16A34A', '#D97706', '#0B162C', '#2563EB', '#64748B'];

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ metrics }) => {
  if (!metrics) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Loading analytics from database...
      </div>
    );
  }

  const complianceData = [
    { name: 'Compliant Riders', value: metrics.totalCompliantRiders },
    { name: 'Helmet Violations', value: metrics.totalHelmetViolations },
    { name: 'Uncertain Status', value: metrics.totalUncertainDetections },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Helmet Compliance Rate</p>
          <p className="text-3xl font-mono font-semibold text-emerald-600 mt-1.5">
            {metrics.compliancePercentage}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Violation Rate</p>
          <p className="text-3xl font-mono font-semibold text-red-600 mt-1.5">
            {metrics.violationPercentage}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total Vehicles Processed</p>
          <p className="text-3xl font-mono font-semibold text-slate-900 mt-1.5">
            {metrics.totalVehiclesDetected}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Most Frequent Violation</p>
          <p className="text-lg font-semibold text-slate-900 mt-2 truncate">
            {metrics.categoryBreakdown.find((c) => c.category !== 'Compliant Check')?.category ||
              'None Recorded'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Violations by Category */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Total Detections by Category
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Distribution across helmet violations, triple riding, and compliant checks
          </p>
          {metrics.categoryBreakdown.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No category records stored yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.categoryBreakdown} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="category" width={150} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Records" fill="#0B162C" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Helmet Compliance Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Rider Helmet Compliance Distribution
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Proportion of compliant riders vs. no-helmet violations vs. uncertain frames
          </p>
          {complianceData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No rider classification data recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={complianceData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={88}
                    label
                  >
                    {complianceData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={
                          entry.name === 'Compliant Riders'
                            ? '#16A34A'
                            : entry.name === 'Helmet Violations'
                              ? '#DC2626'
                              : COLORS[idx % COLORS.length]
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Daily Violation Trends */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Daily Vehicle &amp; Violation Trends
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Time-series comparison across monitored days
          </p>
          {metrics.dailyTrend.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No daily trend data yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="vehicles" name="Vehicles" stroke="#0B162C" strokeWidth={2} />
                  <Line type="monotone" dataKey="violations" name="Violations" stroke="#DC2626" strokeWidth={2} />
                  <Line type="monotone" dataKey="compliant" name="Compliant" stroke="#16A34A" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Monthly Statistics */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            Monthly Enforcement Statistics
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Aggregated monthly violations vs. compliant checks
          </p>
          {metrics.monthlyTrend.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No monthly statistics available yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="violations" name="Violations" fill="#DC2626" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="compliant" name="Compliant" fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
