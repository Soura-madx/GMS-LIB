import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  QrCode,
  RefreshCw,
  Plus,
  Trash2,
  Building2,
  Save,
  Loader2,
  Lock,
  Eye,
  EyeOff,
  IndianRupee,
  Clock,
  Sparkles,
  LayoutGrid,
  Users,
  BookOpen,
  Shield,
  Unplug,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from './Toast.jsx';
import { spaceLabels } from '../utils.js';

const PERM_LABELS = [
  ['can_assign_student', 'Assign Student'],
  ['can_renew_fee', 'Collect / Renew Fee'],
  ['can_vacate_student', 'Vacate Student'],
  ['can_reopen_student', 'Reopen Vacated'],
  ['can_view_payments', 'View Payments'],
  ['can_manage_seats', 'Manage Seats'],
  ['can_send_bulk_wa', 'Bulk WhatsApp'],
  ['can_edit_settings', 'Edit Settings'],
];

const WA_META = {
  connected: { label: 'Connected', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
  qr: { label: 'Scan QR', cls: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
  connecting: { label: 'Connecting...', cls: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500 animate-pulse' },
  disconnected: { label: 'Not Connected', cls: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
};


function compressQrFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 650;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function SettingsSidebar({ onClose, onSeatsUpdated }) {
  const { user, library, setLibrary, branches, setBranches, activeBranchId } = useAuth();
  const toast = useToast();
  const labels = spaceLabels(library?.business_type);
  const activeBranch = branches.find((b) => b._id === activeBranchId);

  const hasNonRes = Boolean(library?.features?.reserve_non_reserve);
  const hasWaAuto = Boolean(library?.features?.whatsapp_automation);
  const waEnabled = Boolean(hasWaAuto || library?.features?.whatsapp_bulk_only);
  const isOwner = user?.role === 'owner';

  const sections = [
    { key: 'library', label: 'Library & UPI', icon: BookOpen, show: true },
    { key: 'whatsapp', label: 'WhatsApp', icon: QrCode, show: waEnabled },
    { key: 'fees', label: 'Fee Rules', icon: IndianRupee, show: true },
    { key: 'plans', label: 'Slots & Offers', icon: Clock, show: true },
    { key: 'demo', label: 'Demo', icon: Sparkles, show: true },
    { key: 'seats', label: 'Total Seats', icon: LayoutGrid, show: true },
    { key: 'branch', label: 'Add Branch', icon: Building2, show: isOwner && library?.features?.multi_branch },
    { key: 'login', label: 'Login & Password', icon: Lock, show: isOwner },
    { key: 'staff', label: 'Staff', icon: Users, show: isOwner && library?.features?.staff_enabled },
  ].filter((s) => s.show);

  const [activeTab, setActiveTab] = useState(sections[0]?.key || 'library');

  // Main settings form
  const [form, setForm] = useState({
    name: library?.name || '',
    upi_id: library?.upi_id || '',
    payment_qr: library?.payment_qr || '',
    registration_fee: library?.registration_fee ?? 0,
    demo_enabled: library?.demo_enabled ?? true,
    demo_days: library?.demo_days ?? 2,
    late_fee_grace_days: library?.late_fee_grace_days ?? 5,
    late_fee_amount: library?.late_fee_amount ?? 100,
    reminder_time: library?.reminder_time || '09:30',
    auto_receipt_wa: library?.auto_receipt_wa ?? true,
    slot_plans: library?.slot_plans?.length
      ? library.slot_plans
      : [{ hours: 6, monthly_fee: 600, non_reserved_fee: 450 }],
    offers: library?.offers || [],
  });
  const [saving, setSaving] = useState(false);

  // WhatsApp state
  const [wa, setWa] = useState(null);
  const [waBusy, setWaBusy] = useState(false);
  const [waRefreshing, setWaRefreshing] = useState(false);

  // Total seats
  const [totalSeats, setTotalSeats] = useState(activeBranch?.total_seats || 30);
  const [seatsBusy, setSeatsBusy] = useState(false);

  // Branch
  const [branchName, setBranchName] = useState('');
  const [branchSeats, setBranchSeats] = useState(30);
  const [branchBusy, setBranchBusy] = useState(false);

  // Login credentials
  const [cred, setCred] = useState({
    phone: library?.phone || '',
    email: library?.email || '',
    old_password: '',
    new_password: '',
  });
  const [credBusy, setCredBusy] = useState(false);
  const [showOldPw, setShowOldPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  // Staff state
  const [staffList, setStaffList] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffBusy, setStaffBusy] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState(null);
  const [editStaffDraft, setEditStaffDraft] = useState({
    is_full_access: false,
    permissions: {},
  });
  const [savingStaffPerm, setSavingStaffPerm] = useState(false);
  const [staffForm, setStaffForm] = useState({
    name: '',
    phone: '',
    password: '',
    is_full_access: false,
    branch_ids: [],
    permissions: {
      can_assign_student: true,
      can_renew_fee: true,
      can_vacate_student: false,
      can_reopen_student: true,
      can_view_payments: false,
      can_manage_seats: false,
      can_send_bulk_wa: false,
      can_edit_settings: false,
    },
  });

  useEffect(() => {
    if (activeBranch?.total_seats) setTotalSeats(activeBranch.total_seats);
  }, [activeBranch]);

  const loadWa = useCallback(
    async (spin = false) => {
      if (!waEnabled) return;
      if (spin) setWaRefreshing(true);
      try {
        const res = await api('/whatsapp/status');
        setWa(res);
      } catch {
        // silent
      } finally {
        if (spin) setWaRefreshing(false);
      }
    },
    [waEnabled]
  );

  useEffect(() => {
    if (activeTab === 'whatsapp') loadWa(false);
  }, [activeTab, loadWa]);

  useEffect(() => {
    if (activeTab !== 'whatsapp' || !waEnabled) return undefined;
    if (wa?.status !== 'connecting' && wa?.status !== 'qr') return undefined;
    const t = setInterval(() => loadWa(false), 3000);
    return () => clearInterval(t);
  }, [activeTab, waEnabled, wa?.status, loadWa]);

  const loadStaff = useCallback(async () => {
    if (!isOwner || !library?.features?.staff_enabled) return;
    setStaffLoading(true);
    try {
      const r = await api('/staff');
      setStaffList(r.staff || []);
    } catch (e) {
      toast.err(e.message);
    } finally {
      setStaffLoading(false);
    }
  }, [isOwner, library?.features?.staff_enabled]);

  useEffect(() => {
    if (activeTab === 'staff') loadStaff();
  }, [activeTab, loadStaff]);

  const saveSettings = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        registration_fee: Number(form.registration_fee) || 0,
        demo_days: Math.min(30, Math.max(1, Number(form.demo_days) || 1)),
        late_fee_grace_days: Math.max(0, Number(form.late_fee_grace_days) || 0),
        late_fee_amount: Math.max(0, Number(form.late_fee_amount) || 0),
        slot_plans: form.slot_plans.map((p) => ({
          hours: Math.max(1, Math.min(24, Number(p.hours) || 1)),
          monthly_fee: Math.max(0, Number(p.monthly_fee) || 0),
          non_reserved_fee: Math.max(0, Number(p.non_reserved_fee) || 0),
        })),
        offers: form.offers.map((o) => ({
          ...o,
          value: Number(o.value) || 0,
          hours: Number(o.hours) || 0,
          min_months: Math.max(1, Number(o.min_months) || 1),
        })),
      };
      const res = await api('/library/settings', { method: 'PUT', body: payload });
      setLibrary(res.library);
      toast.ok('Settings saved!');
    } catch (err) {
      toast.err(err.message);
    } finally {
      setSaving(false);
    }
  };

  const connectWa = async () => {
    setWaBusy(true);
    try {
      const r = await api('/whatsapp/connect', { method: 'POST', body: { fresh: true } });
      setWa(r);
      setTimeout(() => loadWa(false), 2500);
    } catch {
      toast.err('Could not generate QR right now.');
    } finally {
      setWaBusy(false);
    }
  };

  const disconnectWa = async () => {
    if (!window.confirm('Disconnect WhatsApp session?')) return;
    setWaBusy(true);
    try {
      const r = await api('/whatsapp/disconnect', { method: 'POST' });
      setWa(r);
      toast.ok('WhatsApp disconnected');
    } catch (err) {
      toast.err(err.message);
    } finally {
      setWaBusy(false);
    }
  };

  const updateTotalSeats = async () => {
    const n = Number(totalSeats);
    if (!Number.isFinite(n) || n < 1 || n > 500) return toast.err('Enter 1 to 500');
    setSeatsBusy(true);
    try {
      const res = await api('/seats/total', {
        method: 'PUT',
        body: { branch_id: activeBranchId, total_seats: n },
      });
      setBranches(branches.map((b) => (b._id === activeBranchId ? { ...b, total_seats: res.total_seats } : b)));
      setTotalSeats(res.total_seats);
      toast.ok(`Total ${labels.units.toLowerCase()} updated to ${res.total_seats}`);
      if (onSeatsUpdated) onSeatsUpdated();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setSeatsBusy(false);
    }
  };

  const addBranch = async (e) => {
    e.preventDefault();
    setBranchBusy(true);
    try {
      const res = await api('/branches', {
        method: 'POST',
        body: { name: branchName.trim(), total_seats: Number(branchSeats) || 30 },
      });
      setBranches([...branches, res.branch]);
      setBranchName('');
      toast.ok(`Branch "${res.branch.name}" added`);
    } catch (err) {
      toast.err(err.message);
    } finally {
      setBranchBusy(false);
    }
  };

  const updateCredentials = async (e) => {
    e.preventDefault();
    setCredBusy(true);
    try {
      const res = await api('/library/credentials', { method: 'PUT', body: cred });
      setLibrary(res.library);
      setCred((p) => ({ ...p, old_password: '', new_password: '' }));
      toast.ok(res.message || 'Login details updated');
    } catch (err) {
      toast.err(err.message);
    } finally {
      setCredBusy(false);
    }
  };

  const createStaff = async (e) => {
    e.preventDefault();
    setStaffBusy(true);
    try {
      await api('/staff', { method: 'POST', body: staffForm });
      toast.ok(`Staff ${staffForm.name} created`);
      setStaffForm((p) => ({ ...p, name: '', phone: '', password: '' }));
      loadStaff();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setStaffBusy(false);
    }
  };

  const startEditStaff = (m) => {
    setEditingStaffId(m._id);
    const currentPerms = {};
    for (const [k] of PERM_LABELS) {
      currentPerms[k] = Boolean(m.permissions?.[k]);
    }
    setEditStaffDraft({
      is_full_access: Boolean(m.is_full_access),
      permissions: currentPerms,
    });
  };

  const saveEditStaff = async (staffId) => {
    setSavingStaffPerm(true);
    try {
      await api(`/staff/${staffId}`, {
        method: 'PUT',
        body: {
          is_full_access: editStaffDraft.is_full_access,
          permissions: editStaffDraft.permissions,
        },
      });
      toast.ok('Staff permissions updated!');
      setEditingStaffId(null);
      loadStaff();
    } catch (err) {
      toast.err(err.message || 'Could not update staff permissions');
    } finally {
      setSavingStaffPerm(false);
    }
  };

  const toggleStaffFull = async (m) => {
    await api(`/staff/${m._id}`, { method: 'PUT', body: { is_full_access: !m.is_full_access } });
    toast.ok('Staff access updated');
    loadStaff();
  };

  const removeStaff = async (m) => {
    if (!window.confirm(`Remove staff ${m.name}?`)) return;
    await api(`/staff/${m._id}`, { method: 'DELETE' });
    toast.ok('Staff removed');
    loadStaff();
  };

  const waMeta = WA_META[wa?.status] || WA_META.disconnected;
  const inputCls =
    'h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#107C41]';
  const labelCls = 'mb-1 block text-[11px] font-medium text-slate-600';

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
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#107C41] px-5 py-3.5 text-white">
          <h2 className="text-sm font-semibold">Settings — {library?.name || 'ReadFlix Pro'}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/15">
            <X size={17} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Left Vertical Sidebar Menu */}
          <aside className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0">
            {sections.map(({ key, label, icon: Icon }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-[#107C41] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <Icon size={14} />
                  <span>{label}</span>
                </button>
              );
            })}
          </aside>

          {/* Right Content Panel */}
          <div className="flex-1 overflow-y-auto p-5 text-xs">
            {/* 1. Personal Library & UPI */}
            {activeTab === 'library' && (
              <form onSubmit={saveSettings} className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Personal Library Settings</h3>
                <div>
                  <label className={labelCls}>Library Name</label>
                  <input
                    className={inputCls}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className={labelCls}>UPI ID (shown in WhatsApp reminders)</label>
                  <input
                    className={inputCls}
                    placeholder="yourname@upi"
                    value={form.upi_id}
                    onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                  />
                </div>
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <label className={labelCls}>Payment QR Code (auto-sent with WhatsApp reminders)</label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const dataUrl = await compressQrFile(file);
                        setForm((p) => ({ ...p, payment_qr: dataUrl }));
                      } catch (err) {
                        toast.err(err.message || 'Could not process QR image');
                      }
                    }}
                    className="block w-full text-[11px] text-slate-600 file:mr-2.5 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white hover:file:bg-slate-800"
                  />
                  {form.payment_qr && (
                    <div className="flex items-start gap-3 pt-1">
                      <img
                        src={form.payment_qr}
                        alt="Payment QR Preview"
                        className="h-32 w-32 rounded-lg border border-slate-200 bg-white object-contain p-1"
                      />
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, payment_qr: '' }))}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-100"
                      >
                        Remove QR
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  Save Library Details
                </button>
              </form>
            )}

            {/* 2. WhatsApp Connection */}
            {activeTab === 'whatsapp' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">WhatsApp Connection</h3>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${waMeta.cls}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${waMeta.dot}`} />
                    {waMeta.label} {wa?.phone ? `· ${wa.phone}` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={connectWa}
                    disabled={waBusy}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {waBusy ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
                    Generate QR
                  </button>
                  <button
                    type="button"
                    onClick={() => loadWa(true)}
                    disabled={waRefreshing}
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700"
                  >
                    <RefreshCw size={13} className={waRefreshing ? 'animate-spin' : ''} /> Refresh
                  </button>
                  {wa?.status === 'connected' && (
                    <button
                      type="button"
                      onClick={disconnectWa}
                      disabled={waBusy}
                      className="flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 font-medium text-rose-700"
                    >
                      <Unplug size={13} /> Disconnect
                    </button>
                  )}
                </div>

                {wa?.qr && (
                  <div className="inline-flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <img src={wa.qr} alt="WhatsApp QR" className="h-44 w-44 rounded bg-white p-1" />
                    <p className="mt-2 text-center text-[11px] text-slate-500">
                      WhatsApp → Linked Devices → Link a Device
                    </p>
                  </div>
                )}

                {hasWaAuto && (
                  <form onSubmit={saveSettings} className="space-y-3 border-t border-slate-200 pt-4">
                    <div>
                      <label className={labelCls}>Daily Auto Reminder Time (IST)</label>
                      <input
                        type="time"
                        className={`${inputCls} w-40`}
                        value={form.reminder_time}
                        onChange={(e) => setForm({ ...form, reminder_time: e.target.value })}
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={form.auto_receipt_wa}
                        onChange={(e) => setForm({ ...form, auto_receipt_wa: e.target.checked })}
                      />
                      Auto-send fee receipt on WhatsApp
                    </label>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                    >
                      {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                      Save Automation Rules
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* 3. Fee Rules */}
            {activeTab === 'fees' && (
              <form onSubmit={saveSettings} className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Fee Settings</h3>
                <div>
                  <label className={labelCls}>Registration Fee (₹)</label>
                  <input
                    type="number"
                    min={0}
                    className={inputCls}
                    value={form.registration_fee}
                    onChange={(e) => setForm({ ...form, registration_fee: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Late Fee Grace Days</label>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={form.late_fee_grace_days}
                      onChange={(e) => setForm({ ...form, late_fee_grace_days: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Late Fee Amount (₹)</label>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={form.late_fee_amount}
                      onChange={(e) => setForm({ ...form, late_fee_amount: e.target.value })}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  Save Fee Settings
                </button>
              </form>
            )}

            {/* 4. Slot Plans & Rates + Offers & Discounts */}
            {activeTab === 'plans' && (
              <form onSubmit={saveSettings} className="space-y-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">Slot Plans &amp; Rates</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          slot_plans: [
                            ...p.slot_plans,
                            { hours: 6, monthly_fee: 600, non_reserved_fee: hasNonRes ? 450 : 0 },
                          ],
                        }))
                      }
                      className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700"
                    >
                      <Plus size={12} /> Add Slot
                    </button>
                  </div>

                  {form.slot_plans.map((p, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className={hasNonRes ? 'col-span-3' : 'col-span-5'}>
                        <label className={labelCls}>Hours</label>
                        <input
                          type="number"
                          min={1}
                          max={24}
                          className={inputCls}
                          value={p.hours}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              slot_plans: prev.slot_plans.map((x, i) =>
                                i === idx ? { ...x, hours: e.target.value } : x
                              ),
                            }))
                          }
                        />
                      </div>
                      <div className={hasNonRes ? 'col-span-4' : 'col-span-5'}>
                        <label className={labelCls}>Reserved (₹)</label>
                        <input
                          type="number"
                          min={0}
                          className={inputCls}
                          value={p.monthly_fee}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              slot_plans: prev.slot_plans.map((x, i) =>
                                i === idx ? { ...x, monthly_fee: e.target.value } : x
                              ),
                            }))
                          }
                        />
                      </div>
                      {hasNonRes && (
                        <div className="col-span-3">
                          <label className={labelCls}>Non-Res (₹)</label>
                          <input
                            type="number"
                            min={0}
                            className={inputCls}
                            value={p.non_reserved_fee ?? 0}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                slot_plans: prev.slot_plans.map((x, i) =>
                                  i === idx ? { ...x, non_reserved_fee: e.target.value } : x
                                ),
                              }))
                            }
                          />
                        </div>
                      )}
                      <div className="col-span-2 flex justify-end">
                        <button
                          type="button"
                          disabled={form.slot_plans.length <= 1}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              slot_plans: prev.slot_plans.filter((_, i) => i !== idx),
                            }))
                          }
                          className="flex h-9 w-9 items-center justify-center rounded border border-slate-300 bg-white text-rose-600 disabled:opacity-40"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Offers & Discounts */}
                <div className="space-y-2.5 border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">Offers &amp; Discounts</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          offers: [
                            ...p.offers,
                            { label: '3 Month Offer', type: 'percent', value: 10, hours: 0, min_months: 3, new_only: false },
                          ],
                        }))
                      }
                      className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700"
                    >
                      <Plus size={12} /> Add Offer
                    </button>
                  </div>

                  {form.offers.map((o, idx) => (
                    <div key={idx} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          className={inputCls}
                          placeholder="Offer Label"
                          value={o.label}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              offers: prev.offers.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                            }))
                          }
                        />
                        <select
                          className={inputCls}
                          value={o.type}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              offers: prev.offers.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)),
                            }))
                          }
                        >
                          <option value="percent">% Off</option>
                          <option value="flat">Flat ₹ Off</option>
                          <option value="fixed">Fixed ₹ Price</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className={labelCls}>Value</label>
                          <input
                            type="number"
                            className={inputCls}
                            value={o.value}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                offers: prev.offers.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)),
                              }))
                            }
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Hrs (0=All)</label>
                          <input
                            type="number"
                            className={inputCls}
                            value={o.hours}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                offers: prev.offers.map((x, i) => (i === idx ? { ...x, hours: e.target.value } : x)),
                              }))
                            }
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Min Months</label>
                          <input
                            type="number"
                            min={1}
                            className={inputCls}
                            value={o.min_months}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                offers: prev.offers.map((x, i) => (i === idx ? { ...x, min_months: e.target.value } : x)),
                              }))
                            }
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={Boolean(o.new_only)}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                offers: prev.offers.map((x, i) => (i === idx ? { ...x, new_only: e.target.checked } : x)),
                              }))
                            }
                          />
                          New admissions only
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              offers: prev.offers.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-[11px] font-medium text-rose-600"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  Save Slots &amp; Offers
                </button>
              </form>
            )}

            {/* 5. Demo Settings */}
            {activeTab === 'demo' && (
              <form onSubmit={saveSettings} className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Demo Settings</h3>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={form.demo_enabled}
                    onChange={(e) => setForm({ ...form, demo_enabled: e.target.checked })}
                  />
                  Enable Free Demo Option
                </label>
                <div>
                  <label className={labelCls}>Demo Days (1 - 30)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    className={`${inputCls} w-32`}
                    value={form.demo_days}
                    onChange={(e) => setForm({ ...form, demo_days: e.target.value })}
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  Save Demo Settings
                </button>
              </form>
            )}

            {/* 6. Total Seats */}
            {activeTab === 'seats' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Total {labels.units} (Increase / Decrease)</h3>
                <p className="text-slate-500">
                  Active Branch: <strong className="text-slate-800">{activeBranch?.name || 'Main Branch'}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={totalSeats}
                    onChange={(e) => setTotalSeats(e.target.value)}
                    className={`${inputCls} w-28 font-semibold`}
                  />
                  <button
                    type="button"
                    disabled={seatsBusy}
                    onClick={updateTotalSeats}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white disabled:opacity-60"
                  >
                    {seatsBusy && <Loader2 size={13} className="animate-spin" />}
                    Update Total {labels.units}
                  </button>
                </div>
              </div>
            )}

            {/* 7. Add Branch */}
            {activeTab === 'branch' && (
              <form onSubmit={addBranch} className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Add New Branch</h3>
                <div>
                  <label className={labelCls}>Branch Name *</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. Vijay Nagar Branch"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className={labelCls}>Initial {labels.units}</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    className={`${inputCls} w-32`}
                    value={branchSeats}
                    onChange={(e) => setBranchSeats(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  disabled={branchBusy}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                >
                  {branchBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Create Branch
                </button>
              </form>
            )}

            {/* 8. Login Details & Password */}
            {activeTab === 'login' && (
              <form onSubmit={updateCredentials} className="space-y-3.5">
                <h3 className="text-sm font-semibold text-slate-900">Login Details &amp; Password</h3>
                <div>
                  <label className={labelCls}>Login Phone (10 digits)</label>
                  <input
                    className={inputCls}
                    maxLength={10}
                    value={cred.phone}
                    onChange={(e) => setCred({ ...cred, phone: e.target.value.replace(/\D/g, '') })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Owner Email</label>
                  <input
                    type="email"
                    className={inputCls}
                    value={cred.email}
                    onChange={(e) => setCred({ ...cred, email: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Current Password *</label>
                  <div className="relative">
                    <input
                      type={showOldPw ? 'text' : 'password'}
                      required
                      className={`${inputCls} pr-9`}
                      value={cred.old_password}
                      onChange={(e) => setCred({ ...cred, old_password: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => setShowOldPw((v) => !v)}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400"
                    >
                      {showOldPw ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>New Password (optional)</label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      className={`${inputCls} pr-9`}
                      placeholder="Leave blank to keep unchanged"
                      value={cred.new_password}
                      onChange={(e) => setCred({ ...cred, new_password: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400"
                    >
                      {showNewPw ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={credBusy}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                >
                  {credBusy && <Loader2 size={13} className="animate-spin" />}
                  Update Login Details
                </button>
              </form>
            )}

            {/* 9. Staff Management */}
            {activeTab === 'staff' && (
              <div className="space-y-4">
                <form onSubmit={createStaff} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <h3 className="text-sm font-semibold text-slate-900">Add Staff / Manager</h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      className={inputCls}
                      placeholder="Name *"
                      value={staffForm.name}
                      onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                      required
                    />
                    <input
                      className={inputCls}
                      placeholder="10-digit Phone *"
                      maxLength={10}
                      value={staffForm.phone}
                      onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value.replace(/\D/g, '') })}
                      required
                    />
                    <input
                      type="password"
                      className={inputCls}
                      placeholder="Password *"
                      value={staffForm.password}
                      onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                      required
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 rounded bg-indigo-50 p-2 font-semibold text-indigo-800">
                    <input
                      type="checkbox"
                      checked={staffForm.is_full_access}
                      onChange={(e) => setStaffForm({ ...staffForm, is_full_access: e.target.checked })}
                    />
                    <Shield size={13} /> Full Manager Access
                  </label>
                  {!staffForm.is_full_access && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {PERM_LABELS.map(([k, lbl]) => (
                        <label key={k} className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px]">
                          <input
                            type="checkbox"
                            checked={staffForm.permissions[k]}
                            onChange={(e) =>
                              setStaffForm({
                                ...staffForm,
                                permissions: { ...staffForm.permissions, [k]: e.target.checked },
                              })
                            }
                          />
                          {lbl}
                        </label>
                      ))}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={staffBusy}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-[#107C41] px-4 font-semibold text-white"
                  >
                    {staffBusy && <Loader2 size={13} className="animate-spin" />}
                    Create Staff
                  </button>
                </form>

                <div className="space-y-2">
                  {staffLoading ? (
                    <Loader2 size={16} className="animate-spin text-slate-500" />
                  ) : (
                    staffList.map((m) => {
                      const isEditing = editingStaffId === m._id;
                      const activePermLabels = PERM_LABELS.filter(([k]) => m.permissions?.[k]).map(([, lbl]) => lbl);
                      return (
                        <div key={m._id} className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="font-semibold text-slate-900">{m.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {m.phone} ·{' '}
                                <span className={m.is_full_access ? 'font-semibold text-indigo-700' : ''}>
                                  {m.is_full_access
                                    ? 'Full Access'
                                    : `${activePermLabels.length} permission${activePermLabels.length === 1 ? '' : 's'}`}
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => (isEditing ? setEditingStaffId(null) : startEditStaff(m))}
                                className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#107C41] hover:text-[#107C41]"
                              >
                                {isEditing ? 'Close' : 'Edit Access'}
                              </button>
                              <button
                                type="button"
                                onClick={() => removeStaff(m)}
                                className="rounded bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          {!isEditing && !m.is_full_access && activePermLabels.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {activePermLabels.map((lbl) => (
                                <span
                                  key={lbl}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                                >
                                  {lbl}
                                </span>
                              ))}
                            </div>
                          )}

                          {isEditing && (
                            <div className="space-y-2.5 border-t border-slate-100 pt-2.5">
                              <label className="flex cursor-pointer items-center gap-2 rounded bg-indigo-50 p-2 font-semibold text-indigo-800">
                                <input
                                  type="checkbox"
                                  checked={editStaffDraft.is_full_access}
                                  onChange={(e) =>
                                    setEditStaffDraft((p) => ({ ...p, is_full_access: e.target.checked }))
                                  }
                                />
                                <Shield size={13} /> Full Manager Access
                              </label>

                              {!editStaffDraft.is_full_access && (
                                <div className="grid grid-cols-2 gap-1.5">
                                  {PERM_LABELS.map(([k, lbl]) => (
                                    <label
                                      key={k}
                                      className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px]"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={Boolean(editStaffDraft.permissions?.[k])}
                                        onChange={(e) =>
                                          setEditStaffDraft((p) => ({
                                            ...p,
                                            permissions: { ...p.permissions, [k]: e.target.checked },
                                          }))
                                        }
                                      />
                                      {lbl}
                                    </label>
                                  ))}
                                </div>
                              )}

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingStaffId(null)}
                                  className="rounded border border-slate-300 px-3 py-1 text-[11px] font-medium text-slate-600"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingStaffPerm}
                                  onClick={() => saveEditStaff(m._id)}
                                  className="flex items-center gap-1 rounded bg-[#107C41] px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                                >
                                  {savingStaffPerm ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />}
                                  Save Access
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
