/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FileImage,
  Video,
  Camera,
  ClipboardList,
  ScanLine,
  BarChart3,
  FileSpreadsheet,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  ShieldAlert,
  MessageSquareText,
} from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import { AuthView } from './components/AuthView';
import { DashboardView, type NavPageId } from './components/DashboardView';
import { ImageDetectionView } from './components/ImageDetectionView';
import { VideoAnalysisView } from './components/VideoAnalysisView';
import { LiveCameraView } from './components/LiveCameraView';
import { ViolationsView } from './components/ViolationsView';
import { AnprView } from './components/AnprView';
import { AnalyticsView } from './components/AnalyticsView';
import { ReportsView } from './components/ReportsView';
import { ChatbotView } from './components/ChatbotView';
import { UsersView } from './components/UsersView';
import { SettingsView } from './components/SettingsView';
import type { AuthUser, DashboardMetrics, SystemSettings } from './types';

interface NavItem {
  id: NavPageId;
  label: string;
  icon: React.FC<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Main Dashboard', icon: LayoutDashboard },
  { id: 'image-detect', label: 'AI Helmet Detection', icon: FileImage },
  { id: 'video-analysis', label: 'Video Analysis', icon: Video },
  { id: 'live-camera', label: 'Live Camera Monitoring', icon: Camera },
  { id: 'violations', label: 'Violation Records', icon: ClipboardList },
  { id: 'anpr', label: 'Number Plate Recognition', icon: ScanLine },
  { id: 'analytics', label: 'Analytics & Statistics', icon: BarChart3 },
  { id: 'reports', label: 'AI Report Generation', icon: FileSpreadsheet },
  { id: 'chatbot', label: 'AI Safety Assistant', icon: MessageSquareText },
  { id: 'users', label: 'User Management', icon: Users, adminOnly: true },
  { id: 'settings', label: 'System Configuration', icon: Settings },
];

const DEFAULT_SETTINGS: SystemSettings = {
  helmetConfidenceThreshold: 0.62,
  motorcycleConfidenceThreshold: 0.42,
  ocrConfidenceThreshold: 55,
  tripleRidingEnabled: true,
  safetyEquipmentCheckEnabled: true,
  inferenceEngine: 'tfjs_coco_cv',
  pythonApiUrl: 'http://localhost:8000',
  customOnnxModelName: '',
  databaseMode: 'sqlite',
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);

  const refreshData = useCallback(async () => {
    setMetricsLoading(true);
    try {
      const [dash, cfg] = await Promise.all([api.getDashboard(), api.getSettings()]);
      setMetrics(dash);
      setSettings(cfg.settings);
    } catch {
      // Errors handled inside respective views
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void refreshData();
    }
  }, [user, refreshData]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    setUser(null);
    setMetrics(null);
    setActivePage('dashboard');
  };

  if (!user) {
    return <AuthView onAuthenticated={(authedUser) => setUser(authedUser)} />;
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'admin'
  );
  const currentNav = visibleNavItems.find((i) => i.id === activePage) || visibleNavItems[0];

  const handleNavigate = (page: NavPageId) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B162C] text-white border-r border-slate-800">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white leading-tight truncate">
              Helmet &amp; Safety AI
            </p>
            <p className="text-[11px] text-slate-400 truncate">Traffic Enforcement</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-white/12 text-white'
                    : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-medium text-white truncate">{user.name}</p>
            <p className="text-[11px] text-slate-400 capitalize truncate">
              {user.role} · {user.badgeId || user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0B162C] text-white flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-semibold">Helmet &amp; Safety AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer ${
                      active ? 'bg-white/12 text-white' : 'text-slate-300 hover:bg-white/6'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-3 rounded-lg bg-slate-800 text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] text-slate-500 truncate">
                AI-Based Helmet and Safety Violation Detection System
              </p>
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activePage !== 'image-detect' && (
              <button
                type="button"
                onClick={() => handleNavigate('image-detect')}
                className="px-3.5 py-2 bg-[#0B162C] hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New Detection
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardView
              user={user}
              metrics={metrics}
              loading={metricsLoading}
              onNavigate={handleNavigate}
            />
          )}
          {activePage === 'image-detect' && (
            <ImageDetectionView
              settings={settings}
              user={user}
              onSaved={() => void refreshData()}
            />
          )}
          {activePage === 'video-analysis' && (
            <VideoAnalysisView
              settings={settings}
              user={user}
              onSaved={() => void refreshData()}
            />
          )}
          {activePage === 'live-camera' && (
            <LiveCameraView
              settings={settings}
              user={user}
              onSaved={() => void refreshData()}
            />
          )}
          {activePage === 'violations' && (
            <ViolationsView user={user} onChanged={() => void refreshData()} />
          )}
          {activePage === 'anpr' && (
            <AnprView user={user} onChanged={() => void refreshData()} />
          )}
          {activePage === 'analytics' && <AnalyticsView metrics={metrics} />}
          {activePage === 'reports' && <ReportsView user={user} />}
          {activePage === 'chatbot' && (
            <ChatbotView user={user} metrics={metrics} settings={settings} />
          )}
          {activePage === 'users' && <UsersView currentUser={user} />}
          {activePage === 'settings' && (
            <SettingsView
              settings={settings}
              user={user}
              onUpdated={(next) => setSettings(next)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
