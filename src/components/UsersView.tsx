import React, { useEffect, useState } from 'react';
import { UserPlus, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser } from '../types';

interface UsersViewProps {
  currentUser: AuthUser;
}

export const UsersView: React.FC<UsersViewProps> = ({ currentUser }) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'officer' | 'analyst' | 'admin'>('officer');
  const [badgeId, setBadgeId] = useState('');
  const [department, setDepartment] = useState('Traffic Enforcement Division');
  const [creating, setCreating] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getUsers();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser.role === 'admin') {
      void loadUsers();
    } else {
      setLoading(false);
    }
  }, [currentUser.role]);

  if (currentUser.role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Administrator privileges are required to manage user accounts and role assignments.
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createUser({ name, email, password, role, badgeId, department });
      setUsers((prev) => [res.user, ...prev]);
      setName('');
      setEmail('');
      setPassword('');
      setBadgeId('');
      setNotice(`Account created for ${res.user.name} (${res.user.role}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateRole = async (id: number, nextRole: 'admin' | 'officer' | 'analyst') => {
    setError(null);
    try {
      const res = await api.updateUser(id, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u.id === id ? res.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user role.');
    }
  };

  const handleToggleStatus = async (u: AuthUser) => {
    setError(null);
    const nextStatus = u.status === 'active' ? 'disabled' : 'active';
    try {
      const res = await api.updateUser(u.id, { status: nextStatus });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.user : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status.');
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    try {
      await api.deleteUser(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Provision Officer / Analyst Account
        </h2>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          Create authorized accounts with role-based permissions across the traffic monitoring platform.
        </p>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Official Email"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Temporary Password (min 8 chars)"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={badgeId}
            onChange={(e) => setBadgeId(e.target.value)}
            placeholder="Badge ID (e.g. TRF-312)"
            className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="Department"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <div className="flex gap-2">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as typeof role)}
              className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="officer">Enforcement Officer</option>
              <option value="analyst">Safety Analyst</option>
              <option value="admin">Administrator</option>
            </select>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 bg-[#0B162C] hover:bg-slate-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{creating ? 'Adding...' : 'Add User'}</span>
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading user directory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Badge ID</th>
                  <th className="py-3 px-4 font-medium">Department</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {u.name}
                      {u.id === currentUser.id ? ' (You)' : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{u.email}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{u.badgeId || '-'}</td>
                    <td className="py-3 px-4 text-slate-600">{u.department}</td>
                    <td className="py-3 px-4">
                      <select
                        disabled={u.id === currentUser.id}
                        value={u.role}
                        onChange={(e) =>
                          handleUpdateRole(u.id, e.target.value as 'admin' | 'officer' | 'analyst')
                        }
                        className="px-2 py-1 text-xs border border-slate-300 rounded bg-white disabled:opacity-60"
                      >
                        <option value="admin">Admin</option>
                        <option value="officer">Officer</option>
                        <option value="analyst">Analyst</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={u.id === currentUser.id}
                        onClick={() => handleToggleStatus(u)}
                        className={`text-xs font-medium cursor-pointer disabled:opacity-60 ${
                          u.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {u.status === 'active' ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.id !== currentUser.id && (
                        <>
                          {confirmDeleteId === u.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDelete(u.id)}
                                className="px-2 py-1 bg-red-600 text-white rounded text-[11px] cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(u.id)}
                              className="p-1.5 rounded hover:bg-red-100 text-red-600 cursor-pointer"
                              title="Delete User"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
