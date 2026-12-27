import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, ClipboardList, Plus } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from './Toast.jsx';

export default function EnquiriesDrawer({ onClose }) {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const [list, setList] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    preferred_slot: '',
    source: 'walk_in',
    notes: '',
  });

  const load = useCallback(async () => {
    if (!activeBranchId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ branch_id: activeBranchId });
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await api(`/enquiries?${qs.toString()}`);
      setList(res.enquiries || []);
    } catch (err) {
      toast.err(err.message);
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/enquiries', {
        method: 'POST',
        body: { ...form, branch_id: activeBranchId },
      });
      setForm({ name: '', phone: '', preferred_slot: '', source: 'walk_in', notes: '' });
      toast.ok('Enquiry saved');
      await load();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      await api(`/enquiries/${id}`, { method: 'PUT', body: { status } });
      toast.ok(`Marked as ${status}`);
      await load();
    } catch (err) {
      toast.err(err.message);
    }
  };

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10000] flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#107C41] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <ClipboardList size={17} />
            <h2 className="text-sm font-semibold">Enquiries</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/15">
            <X size={17} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          <form onSubmit={add} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5">
            <input
              required
              placeholder="Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="h-8 rounded border border-slate-300 bg-white px-2 outline-none focus:border-[#107C41]"
            />
            <input
              required
              maxLength={10}
              placeholder="Phone *"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })}
              className="h-8 rounded border border-slate-300 bg-white px-2 outline-none focus:border-[#107C41]"
            />
            <input
              placeholder="Preferred slot"
              value={form.preferred_slot}
              onChange={(e) => setForm({ ...form, preferred_slot: e.target.value })}
              className="h-8 rounded border border-slate-300 bg-white px-2 outline-none focus:border-[#107C41]"
            />
            <input
              placeholder="Notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="h-8 rounded border border-slate-300 bg-white px-2 outline-none focus:border-[#107C41]"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex h-8 items-center justify-center gap-1 rounded bg-[#107C41] font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={13} />} Add
            </button>
          </form>

          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700">Total: {list.length}</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded border border-slate-300 bg-white px-2"
            >
              <option value="all">All Status</option>
              <option value="open">Open</option>
              <option value="converted">Converted</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded border border-slate-300">
            <table className="w-full border-collapse text-left">
              <thead className="bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5">Name</th>
                  <th className="border border-slate-300 px-2 py-1.5">Phone</th>
                  <th className="border border-slate-300 px-2 py-1.5">Slot</th>
                  <th className="border border-slate-300 px-2 py-1.5">Notes</th>
                  <th className="border border-slate-300 px-2 py-1.5">Status</th>
                  <th className="border border-slate-300 px-2 py-1.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      <Loader2 size={16} className="mx-auto animate-spin" />
                    </td>
                  </tr>
                ) : list.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No enquiries found
                    </td>
                  </tr>
                ) : (
                  list.map((e) => (
                    <tr key={e.id || e._id} className="hover:bg-slate-50">
                      <td className="border border-slate-300 px-2 py-1.5 font-medium">{e.name}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono">{e.phone}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{e.preferred_slot || '—'}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{e.notes || '—'}</td>
                      <td className="border border-slate-300 px-2 py-1.5 capitalize">{e.status}</td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <div className="flex gap-1">
                          {e.status !== 'converted' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(e.id || e._id, 'converted')}
                              className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                            >
                              Converted
                            </button>
                          )}
                          {e.status !== 'closed' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(e.id || e._id, 'closed')}
                              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              Close
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
