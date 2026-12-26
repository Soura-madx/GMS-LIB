import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

export default function Enquiries() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const [list, setList] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [form, setForm] = useState({
    name: '',
    phone: '',
    preferred_slot: '',
    source: 'walk_in',
    notes: '',
  });
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!activeBranchId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ branch_id: activeBranchId });
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const data = await api(`/enquiries?${qs.toString()}`);
      setList(data.enquiries || []);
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
    try {
      await api('/enquiries', {
        method: 'POST',
        body: { ...form, branch_id: activeBranchId },
      });
      setForm({ name: '', phone: '', preferred_slot: '', source: 'walk_in', notes: '' });
      toast.ok('Enquiry added');
      await load();
    } catch (err) {
      toast.err(err.message);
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

  return (
    <div className="min-h-screen bg-[#F3F4F6] p-3 text-xs">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-sm font-bold text-slate-900">Enquiries</h1>
        <Link to="/" className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
          ← Back to Sheet
        </Link>
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <form onSubmit={add} className="flex flex-wrap gap-1.5">
          <input required placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="border border-slate-300 bg-white px-2 py-1" />
          <input required placeholder="Phone (10 digits)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="border border-slate-300 bg-white px-2 py-1" />
          <input placeholder="Preferred slot" value={form.preferred_slot} onChange={(e) => setForm({ ...form, preferred_slot: e.target.value })} className="border border-slate-300 bg-white px-2 py-1" />
          <input placeholder="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="border border-slate-300 bg-white px-2 py-1" />
          <button className="border border-[#107C41] bg-[#107C41] px-3 py-1 font-medium text-white">+ Enquiry</button>
        </form>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="border border-slate-300 bg-white px-2 py-1">
          <option value="all">All Status</option>
          <option value="open">Open</option>
          <option value="converted">Converted</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      <div className="overflow-x-auto bg-white">
        <table className="w-full border-collapse border border-slate-300 text-left">
          <thead className="bg-slate-100">
            <tr>
              <th className="border border-slate-300 px-2 py-1.5">Name</th>
              <th className="border border-slate-300 px-2 py-1.5">Phone</th>
              <th className="border border-slate-300 px-2 py-1.5">Slot</th>
              <th className="border border-slate-300 px-2 py-1.5">Source</th>
              <th className="border border-slate-300 px-2 py-1.5">Notes</th>
              <th className="border border-slate-300 px-2 py-1.5">Status</th>
              <th className="border border-slate-300 px-2 py-1.5">Action</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id || e._id}>
                <td className="border border-slate-300 px-2 py-1.5">{e.name}</td>
                <td className="border border-slate-300 px-2 py-1.5">{e.phone}</td>
                <td className="border border-slate-300 px-2 py-1.5">{e.preferred_slot || '-'}</td>
                <td className="border border-slate-300 px-2 py-1.5">{e.source || 'walk_in'}</td>
                <td className="border border-slate-300 px-2 py-1.5">{e.notes || '-'}</td>
                <td className="border border-slate-300 px-2 py-1.5 capitalize">{e.status}</td>
                <td className="border border-slate-300 px-2 py-1.5">
                  <div className="flex gap-1">
                    {e.status !== 'converted' && (
                      <button type="button" onClick={() => updateStatus(e.id || e._id, 'converted')} className="border border-slate-300 px-1.5 py-0.5 hover:bg-emerald-50">
                        Converted
                      </button>
                    )}
                    {e.status !== 'closed' && (
                      <button type="button" onClick={() => updateStatus(e.id || e._id, 'closed')} className="border border-slate-300 px-1.5 py-0.5 hover:bg-rose-50">
                        Close
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!loading && list.length === 0 && (
              <tr>
                <td colSpan={7} className="border border-slate-300 px-2 py-4 text-center text-slate-500">
                  No enquiries
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}