import React, { useEffect, useState } from 'react';
import { ShieldAlert, Lock, UserPlus, KeyRound, ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

type AuthTab = 'login' | 'register' | 'forgot' | 'setup';

export const AuthView: React.FC<AuthViewProps> = ({ onAuthenticated }) => {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [tab, setTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [department, setDepartment] = useState('Traffic Enforcement Division');
  const [role, setRole] = useState<'officer' | 'analyst'>('officer');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryRequested, setRecoveryRequested] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .authStatus()
      .then((res) => {
        if (!active) return;
        setInitialized(res.initialized);
        setRequiresPasscode(res.requiresBootstrapPasscode);
        setTab(res.initialized ? 'login' : 'setup');
      })
      .catch((err) => {
        if (!active) return;
        setInitialized(true);
        setError(err instanceof Error ? err.message : 'Unable to reach authentication service.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      if (tab === 'setup') {
        const res = await api.setupAdmin({
          name,
          email,
          password,
          badgeId: badgeId || 'CMD-001',
          department,
          bootstrapPasscode: requiresPasscode ? bootstrapPasscode : undefined,
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (tab === 'login') {
        const res = await api.login({ email, password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (tab === 'register') {
        const res = await api.register({
          name,
          email,
          password,
          badgeId,
          department,
          role,
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (tab === 'forgot') {
        if (!recoveryRequested) {
          const res = await api.forgotPassword({ email, badgeId });
          setNotice(res.message);
          setRecoveryRequested(true);
        } else {
          const res = await api.resetPassword({ email, code: resetCode, newPassword });
          setNotice(res.message);
          setRecoveryRequested(false);
          setTab('login');
          setPassword('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#081020] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-slate-100">
          <div className="w-9 h-9 rounded-lg bg-red-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-white" />
          </div>
          <h1 className="text-base font-semibold text-slate-900 leading-snug">
            AI-Based Helmet and Safety Violation Detection System
          </h1>
        </div>

        {initialized === null ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Loading...
          </div>
        ) : (
          <>
            <h2 className="text-lg font-semibold text-slate-900 mb-4">
              {tab === 'setup' && 'Administrator Setup'}
              {tab === 'login' && 'Sign In'}
              {tab === 'register' && 'Register'}
              {tab === 'forgot' && 'Reset Password'}
            </h2>

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                <span>{notice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {(tab === 'setup' || tab === 'register') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              {(tab === 'setup' || tab === 'register' || tab === 'forgot') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Badge ID
                    </label>
                    <input
                      type="text"
                      value={badgeId}
                      onChange={(e) => setBadgeId(e.target.value)}
                      placeholder={tab === 'setup' ? 'CMD-001' : 'TRF-204'}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  {tab !== 'forgot' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        {tab === 'register' ? 'Role' : 'Department'}
                      </label>
                      {tab === 'register' ? (
                        <select
                          value={role}
                          onChange={(e) => setRole(e.target.value as 'officer' | 'analyst')}
                          className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                        >
                          <option value="officer">Officer</option>
                          <option value="analyst">Analyst</option>
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {tab !== 'forgot' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password {tab !== 'login' && '(min 8 characters)'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={tab === 'login' ? 1 : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}

              {tab === 'setup' && requiresPasscode && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Bootstrap Passcode
                  </label>
                  <input
                    type="password"
                    required
                    value={bootstrapPasscode}
                    onChange={(e) => setBootstrapPasscode(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}

              {tab === 'forgot' && recoveryRequested && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Recovery Code
                    </label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="A1B2C3"
                      className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      New Password (min 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {tab === 'setup' && <Lock className="w-4 h-4" />}
                {tab === 'login' && <ArrowRight className="w-4 h-4" />}
                {tab === 'register' && <UserPlus className="w-4 h-4" />}
                {tab === 'forgot' && <KeyRound className="w-4 h-4" />}
                <span>
                  {loading
                    ? 'Please wait...'
                    : tab === 'setup'
                      ? 'Create Admin & Sign In'
                      : tab === 'login'
                        ? 'Sign In'
                        : tab === 'register'
                          ? 'Register'
                          : recoveryRequested
                            ? 'Reset Password'
                            : 'Request Code'}
                </span>
              </button>
            </form>

            {initialized && (
              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                {tab !== 'login' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError(null);
                      setNotice(null);
                    }}
                    className="hover:text-slate-900 font-medium cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setError(null);
                      setNotice(null);
                    }}
                    className="hover:text-slate-900 font-medium cursor-pointer"
                  >
                    Create Account
                  </button>
                )}

                {tab !== 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('forgot');
                      setError(null);
                      setNotice(null);
                    }}
                    className="hover:text-slate-900 cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
