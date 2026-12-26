import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Send,
  UserPlus,
  MessageCircle,
  Edit3,
  IndianRupee,
  History,
  Check,
  X,
  Download,
  Loader2,
  Plus,
  LogOut,
  RotateCcw,
  Settings as SettingsIcon,
  LayoutGrid,
  Users,
  QrCode,
  SplitSquareVertical,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import SeatModal from '../components/SeatModal.jsx';
import StudentDetailModal from '../components/StudentDetailModal.jsx';
import ReopenStudentModal from '../components/ReopenStudentModal.jsx';
import ShiftBlocksEditor from '../components/ShiftBlocksEditor.jsx';
import { fmtDate, fmtINR, spaceLabels, waStatusLink } from '../utils.js';
import {
  extractCourseName,
  stripCourseFromNotes,
  getShiftBlocks,
  getShiftTimingText,
  getShiftHoursText,
  getNameNumberColorClass,
} from '../utils/studentFormat.js';

function daysBadge(st) {
  if (!st || st.status === 'vacated' || st.status === 'pending') return null;
  const d = Number(st.days_left);
  if (!Number.isFinite(d)) return null;
  if (d < 0) return { label: `${Math.abs(d)}d overdue`, cls: 'text-rose-700 bg-rose-50 border-rose-200' };
  if (d === 0) return { label: 'Due today', cls: 'text-rose-700 bg-rose-50 border-rose-200' };
  if (d <= 5) return { label: `${d}d left`, cls: 'text-amber-700 bg-amber-50 border-amber-200' };
  return { label: `${d}d left`, cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
}

function ApprovePaymentModal({ student, onClose, onApproved }) {
  const toast = useToast();
  const [months, setMonths] = useState(String(student.plan_months || 1));
  const [amount, setAmount] = useState(String(student.fee_amount || 0));
  const [mode, setMode] = useState('Cash');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/students/${student._id}/approve-payment`, {
        method: 'POST',
        body: {
          plan_months: Math.max(1, Number(months) || 1),
          amount: Math.max(0, Number(amount) || 0),
          payment_mode: mode,
        },
      });
      toast.ok(`${student.name} approved & activated!`);
      onApproved();
      onClose();
    } catch (err) {
      toast.err(err.message || 'Approval failed');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Approve Pending Student</h3>
            <p className="text-[11px] text-slate-500">
              {student.name} · {student.phone}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Amount Received (₹)</label>
              <input
                type="number"
                min={0}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-9 w-full rounded border border-slate-300 px-2.5 font-semibold outline-none focus:border-[#107C41]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Plan Months</label>
              <input
                type="number"
                min={1}
                max={24}
                required
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                className="h-9 w-full rounded border border-slate-300 px-2.5 outline-none focus:border-[#107C41]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Payment Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="h-9 w-full rounded border border-slate-300 bg-white px-2.5 outline-none focus:border-[#107C41]"
            >
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank">Bank</option>
            </select>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded border border-slate-300 bg-white py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
              Approve Now
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

function SplitShiftModal({ student, onClose, onSaved }) {
  const toast = useToast();
  const [blocks, setBlocks] = useState(() => getShiftBlocks(student));
  const [busy, setBusy] = useState(false);

  const totalHours = blocks.reduce((sum, b) => sum + (Number(b.duration_hours) || 0), 0);

  const save = async (e) => {
    e.preventDefault();
    if (!blocks.length) return toast.err('Add at least one shift block');
    setBusy(true);
    try {
      const first = blocks[0];
      await api(`/students/${student._id}`, {
        method: 'PUT',
        body: {
          start_hour: Number(first.start_hour || 0),
          duration_hours: totalHours || Number(first.duration_hours || 12),
          shift_blocks: blocks,
        },
      });
      toast.ok(`Shift updated for ${student.name}`);
      onSaved();
      onClose();
    } catch (err) {
      toast.err(err.message || 'Could not update split shift');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Change / Split Shift</h3>
            <p className="text-[11px] text-slate-500">
              {student.name} · {student.seat_type === 'non_reserved' ? 'Non-Reserved' : `Seat #${student.seat_number}`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={save} className="space-y-3">
          <ShiftBlocksEditor blocks={blocks} onChange={setBlocks} />

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded border border-slate-300 bg-white py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#107C41] py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy && <Loader2 size={13} className="animate-spin" />}
              Save Shift ({totalHours}h)
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default function ExcelSheet() {
  const { user, library, branches, activeBranchId, selectBranch, logout, can } = useAuth();
  const toast = useToast();
  const labels = spaceLabels(library?.business_type);

  const [data, setData] = useState(null);
  const [pendingList, setPendingList] = useState([]);
  const [vacatedList, setVacatedList] = useState([]);
  const [waStatus, setWaStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // all | active | expiring | expired | demo | free | pending | vacated
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [showNonResModal, setShowNonResModal] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [shiftStudent, setShiftStudent] = useState(null);
  const [approveStudent, setApproveStudent] = useState(null);
  const [reopenDetail, setReopenDetail] = useState(null);

  // Inline phone edit
  const [editingPhoneId, setEditingPhoneId] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  // Hover states
  const [hoveredFeeId, setHoveredFeeId] = useState(null);
  const [hoveredShiftId, setHoveredShiftId] = useState(null);
  const [hoveredPhoneId, setHoveredPhoneId] = useState(null);

  const waEnabled = Boolean(
    library?.features?.whatsapp_automation || library?.features?.whatsapp_bulk_only
  );

  const load = useCallback(
    async (silent = false) => {
      if (!activeBranchId) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [seatRes, pendRes, vacRes] = await Promise.all([
          api(`/seats?branch_id=${activeBranchId}&filter=all`),
          api(`/students?branch_id=${activeBranchId}&status=pending`).catch(() => ({ students: [] })),
          api(`/students?branch_id=${activeBranchId}&status=vacated`).catch(() => ({ students: [] })),
        ]);
        setData(seatRes);
        setPendingList(pendRes.students || []);
        setVacatedList(vacRes.students || []);
      } catch (e) {
        toast.err(e.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeBranchId]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    if (!waEnabled) return;
    api('/whatsapp/status')
      .then((res) => setWaStatus(res))
      .catch(() => {});
  }, [waEnabled]);

  const activeRows = useMemo(() => {
    const out = [];
    const seats = data?.seats || [];

    for (const seat of seats) {
      const students = seat.students || [];
      if (students.length === 0) {
        out.push({
          rowKey: `empty-${seat._id}`,
          seat,
          student: null,
          isSeatEmpty: true,
          seatNumber: seat.seat_number,
          statusKey: 'free',
        });
      } else {
        students.forEach((st) => {
          const statusKey =
            st.status === 'pending'
              ? 'pending'
              : st.is_demo && st.color_status !== 'expired'
              ? 'demo'
              : st.color_status || 'active';
          out.push({
            rowKey: `st-${st._id}`,
            seat,
            student: { ...st, seat_number: st.seat_number ?? seat.seat_number, seat_type: st.seat_type || 'reserved' },
            isSeatEmpty: false,
            isPending: st.status === 'pending',
            seatNumber: seat.seat_number,
            statusKey,
          });
        });
      }
    }

    const nr = data?.non_reserved_students || [];
    for (const st of nr) {
      const statusKey =
        st.status === 'pending'
          ? 'pending'
          : st.is_demo && st.color_status !== 'expired'
          ? 'demo'
          : st.color_status || 'active';
      out.push({
        rowKey: `nr-${st._id}`,
        seat: null,
        student: { ...st, seat_type: 'non_reserved' },
        isSeatEmpty: false,
        isNonReserved: true,
        isPending: st.status === 'pending',
        seatNumber: 'NR',
        statusKey,
      });
    }

    return out;
  }, [data]);

  const pendingRows = useMemo(
    () =>
      pendingList.map((st) => ({
        rowKey: `pend-${st._id}`,
        seat: null,
        student: st,
        isSeatEmpty: false,
        isPending: true,
        seatNumber: st.seat_type === 'non_reserved' ? 'NR' : (st.seat_number || '-'),
        statusKey: 'pending',
      })),
    [pendingList]
  );

  const vacatedRows = useMemo(
    () =>
      vacatedList.map((st) => ({
        rowKey: `vac-${st._id}`,
        seat: null,
        student: st,
        isSeatEmpty: false,
        isVacated: true,
        seatNumber: st.seat_type === 'non_reserved' ? 'NR' : (st.seat_number || '-'),
        statusKey: 'vacated',
      })),
    [vacatedList]
  );

  const counts = useMemo(() => {
    const c = {
      all: activeRows.length,
      active: 0,
      expiring: 0,
      expired: 0,
      demo: 0,
      free: 0,
      pending: pendingRows.length,
      vacated: vacatedRows.length,
    };
    for (const r of activeRows) {
      if (r.statusKey !== 'pending' && c[r.statusKey] !== undefined) c[r.statusKey] += 1;
    }
    return c;
  }, [activeRows, pendingRows, vacatedRows]);

  const filteredRows = useMemo(() => {
    const source =
      filter === 'vacated'
        ? vacatedRows
        : filter === 'pending'
        ? pendingRows
        : activeRows;
    const q = search.trim().toLowerCase();
    return source.filter((r) => {
      if (filter !== 'all' && filter !== 'vacated' && filter !== 'pending' && r.statusKey !== filter) return false;
      if (!q) return true;
      if (String(r.seatNumber).toLowerCase().includes(q)) return true;
      if (!r.student) return false;
      const shiftTxt = getShiftTimingText(r.student).toLowerCase();
      return (
        r.student.name?.toLowerCase().includes(q) ||
        String(r.student.phone || '').toLowerCase().includes(q) ||
        shiftTxt.includes(q) ||
        String(r.student.notes || '').toLowerCase().includes(q)
      );
    });
  }, [activeRows, pendingRows, vacatedRows, filter, search]);

  const savePhone = async (studentId) => {
    const clean = phoneDraft.replace(/\D/g, '');
    if (clean.length !== 10) return toast.err('Enter a valid 10-digit mobile number');
    setSavingPhone(true);
    try {
      await api(`/students/${studentId}`, {
        method: 'PUT',
        body: { phone: clean },
      });
      toast.ok('Phone number updated');
      setEditingPhoneId(null);
      setPhoneDraft('');
      await load(true);
    } catch (e) {
      toast.err(e.message || 'Failed to update phone');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleQuickReopen = async (st) => {
    try {
      const detail = await api(`/students/${st._id}/details`);
      setReopenDetail(detail);
    } catch (e) {
      toast.err(e.message || 'Could not load student history for reopen');
    }
  };

  const runBulkReminder = async () => {
    if (!window.confirm('Send WhatsApp renewal reminders to all eligible expiring/expired students in this branch?')) return;
    setBulkBusy(true);
    try {
      const r = await api('/whatsapp/bulk-remind', {
        method: 'POST',
        body: { branch_id: activeBranchId, force: false },
      });
      if (r.skipped) toast.warn(`Skipped: ${r.reason || 'Could not run'}`);
      else toast.ok(`Reminders done: ${r.sent ?? 0} sent, ${r.failed ?? 0} failed`);
    } catch (e) {
      toast.err(e.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const exportCSV = () => {
    const header = ['Seat', 'Status', 'Student Name', 'Phone', 'Course', 'Shift Timing', 'Hours', 'Monthly Fee', 'Join Date', 'Expiry Date', 'Days Left', 'Notes'];
    const lines = [header.join(',')];
    for (const r of filteredRows) {
      const st = r.student;
      const vals = [
        r.seatNumber,
        r.statusKey.toUpperCase(),
        st ? `"${String(st.name || '').replace(/"/g, '""')}"` : '"VACANT"',
        st?.phone || '',
        st ? `"${extractCourseName(st.notes).replace(/"/g, '""')}"` : '',
        st ? `"${getShiftTimingText(st).replace(/"/g, '""')}"` : '',
        st ? getShiftHoursText(st) : '',
        st ? Number(st.fee_amount || 0) : '',
        st?.join_date ? fmtDate(st.join_date) : '',
        st?.expiry_date ? fmtDate(st.expiry_date) : '',
        st?.days_left ?? '',
        st?.notes ? `"${stripCourseFromNotes(st.notes).replace(/"/g, '""')}"` : '',
      ];
      lines.push(vals.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(library?.name || 'ReadFlix').replace(/\s+/g, '_')}_Sheet.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLogout = () => {
    logout();
    window.location.href = '/login';
  };

  const waConnected = waStatus?.status === 'connected';

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F4F6] text-slate-900">
      {/* Top Compact Excel Ribbon Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-300 bg-[#107C41] text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-white/15 text-sm font-bold tracking-tight">
              XL
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold">{library?.name || 'ReadFlix Pro'}</h1>
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-medium">
                  Single-Sheet Excel
                </span>
              </div>
              <p className="text-[11px] text-emerald-100">
                {user?.name || 'Owner'} · Hover on Phone, Shift, or Fee for quick actions
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {branches.length > 1 && (
              <select
                value={activeBranchId}
                onChange={(e) => selectBranch(e.target.value)}
                className="h-8 rounded border border-white/25 bg-white/15 px-2 text-xs font-medium text-white outline-none"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id} className="text-slate-900">
                    {b.name}
                  </option>
                ))}
              </select>
            )}

            {/* Pinned WhatsApp Status Badge */}
            {waEnabled && (
              <Link
                to="/settings"
                title="WhatsApp Connection & QR Code"
                className={`flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition ${
                  waConnected
                    ? 'border-emerald-300/40 bg-emerald-900/40 text-emerald-100 hover:bg-emerald-900/60'
                    : 'border-amber-300/50 bg-amber-500/25 text-amber-100 hover:bg-amber-500/40'
                }`}
              >
                <QrCode size={13} />
                <span className={`h-1.5 w-1.5 rounded-full ${waConnected ? 'bg-emerald-300' : 'bg-amber-300 animate-pulse'}`} />
                <span className="hidden sm:inline">{waConnected ? 'WA Linked' : 'Link WA'}</span>
              </Link>
            )}

            {waEnabled && can('can_send_bulk_wa') && (
              <button
                type="button"
                onClick={runBulkReminder}
                disabled={bulkBusy}
                className="flex h-8 items-center gap-1.5 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25 disabled:opacity-60"
              >
                {bulkBusy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Bulk WA
              </button>
            )}

            {library?.features?.reserve_non_reserve && can('can_assign_student') && (
              <button
                type="button"
                onClick={() => setShowNonResModal(true)}
                className="flex h-8 items-center gap-1.5 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              >
                <UserPlus size={13} />
                + Non-Res
              </button>
            )}

            <button
              type="button"
              onClick={exportCSV}
              className="flex h-8 items-center gap-1.5 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
            >
              <Download size={13} />
              <span className="hidden sm:inline">CSV</span>
            </button>

            <Link
              to="/enquiries"
              className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              title="Enquiries"
            >
              <ClipboardList size={13} />
              <span className="hidden lg:inline">Enquiries</span>
            </Link>

            <Link
              to="/payments"
              className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              title="Payments Report"
            >
              <IndianRupee size={13} />
              <span className="hidden lg:inline">Payments</span>
            </Link>

            <Link
              to="/map"
              className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              title="Visual Seat Map"
            >
              <LayoutGrid size={13} />
              <span className="hidden lg:inline">Map</span>
            </Link>

            {user?.role === 'owner' && library?.features?.staff_enabled && (
              <Link
                to="/staff"
                className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
                title="Staff Management"
              >
                <Users size={13} />
                <span className="hidden lg:inline">Staff</span>
              </Link>
            )}

            {can('can_edit_settings') && (
              <Link
                to="/settings"
                className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
                title="Settings & WhatsApp QR"
              >
                <SettingsIcon size={13} />
              </Link>
            )}

            <button
              type="button"
              onClick={() => load(true)}
              disabled={refreshing}
              className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              title="Refresh sheet"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="flex h-8 items-center gap-1 rounded border border-white/25 bg-black/15 px-2.5 text-xs font-medium hover:bg-rose-600"
              title="Logout"
            >
              <LogOut size={13} />
            </button>
          </div>
        </div>

        {/* Formula-style Toolbar: Filter Tabs + Instant Search */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-white px-3 py-1.5 text-slate-800">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { k: 'all', label: 'All', count: counts.all, cls: 'bg-slate-900 text-white' },
              { k: 'active', label: 'Active', count: counts.active, cls: 'bg-emerald-600 text-white' },
              { k: 'expiring', label: 'Expiring', count: counts.expiring, cls: 'bg-amber-500 text-white' },
              { k: 'expired', label: 'Expired', count: counts.expired, cls: 'bg-rose-600 text-white' },
              { k: 'demo', label: 'Demo', count: counts.demo, cls: 'bg-sky-600 text-white' },
              { k: 'free', label: 'Vacant', count: counts.free, cls: 'bg-slate-600 text-white' },
              { k: 'pending', label: 'Pending Approval', count: counts.pending, cls: 'bg-orange-600 text-white' },
              { k: 'vacated', label: 'Vacated (Reopen)', count: counts.vacated, cls: 'bg-indigo-600 text-white' },
            ].map((tab) => {
              const active = filter === tab.k;
              return (
                <button
                  key={tab.k}
                  type="button"
                  onClick={() => setFilter(tab.k)}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? `${tab.cls} border-transparent`
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`rounded px-1 text-[10px] tabular-nums ${active ? 'bg-white/25' : 'bg-slate-200/80 text-slate-600'}`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search seat #, name, phone, shift, notes..."
              className="h-7 w-full rounded border border-slate-300 bg-slate-50 pl-8 pr-7 text-xs outline-none focus:border-[#107C41] focus:bg-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Excel Spreadsheet Grid */}
      <main className="flex-1 overflow-auto p-2 sm:p-3">
        <div className="overflow-x-auto rounded border border-slate-300 bg-white shadow-sm">
          {loading ? (
            <div className="flex items-center justify-center py-24 text-sm text-slate-500">
              <Loader2 className="mr-2 animate-spin text-[#107C41]" size={18} />
              Loading sheet...
            </div>
          ) : (
            <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
              <thead>
                <tr className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <th className="w-10 border border-slate-300 px-2 py-2 text-center">#</th>
                  <th className="w-16 border border-slate-300 px-2 py-2 text-center">{labels.unit}</th>
                  <th className="w-24 border border-slate-300 px-2 py-2 text-center">Status</th>
                  <th className="min-w-[165px] border border-slate-300 px-3 py-2">Student Name</th>
                  <th className="min-w-[165px] border border-slate-300 px-3 py-2">
                    Phone <span className="font-normal lowercase text-slate-400">(hover: edit)</span>
                  </th>
                  <th className="min-w-[120px] border border-slate-300 px-3 py-2">Course / Note</th>
                  <th className="min-w-[185px] border border-slate-300 px-3 py-2">
                    Shift Timing <span className="font-normal lowercase text-slate-400">(hover: split/change)</span>
                  </th>
                  <th className="min-w-[175px] border border-slate-300 px-3 py-2">
                    Monthly Fee <span className="font-normal lowercase text-slate-400">(hover: WA / renew / history)</span>
                  </th>
                  <th className="w-24 border border-slate-300 px-2 py-2 text-center">Join Date</th>
                  <th className="w-28 border border-slate-300 px-2 py-2 text-center">Expiry Date</th>
                  <th className="w-24 border border-slate-300 px-2 py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="border border-slate-200 py-14 text-center text-slate-400">
                      No matching rows found.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => {
                    const st = row.student;
                    const badgeMap = {
                      active: 'bg-emerald-100 text-emerald-800 border-emerald-200',
                      expiring: 'bg-amber-100 text-amber-800 border-amber-200',
                      expired: 'bg-rose-100 text-rose-800 border-rose-200',
                      demo: 'bg-sky-100 text-sky-800 border-sky-200',
                      free: 'bg-slate-100 text-slate-600 border-slate-200',
                      pending: 'bg-orange-100 text-orange-800 border-orange-200',
                      vacated: 'bg-indigo-100 text-indigo-800 border-indigo-200',
                    };
                    const dueInfo = st ? daysBadge(st) : null;
                    const feeVal = st ? fmtINR(st.fee_amount) : '';
                    const courseTxt = st ? extractCourseName(st.notes) : '';
                    const plainNote = st ? stripCourseFromNotes(st.notes) : '';
                    const waUrl = st ? waStatusLink(st, library, null) : '';
                    const nameColorCls = st && !row.isVacated ? getNameNumberColorClass(st) : '';

                    return (
                      <tr
                        key={row.rowKey}
                        className={`transition-colors ${
                          row.isSeatEmpty
                            ? 'bg-slate-50/70 hover:bg-emerald-50/40'
                            : idx % 2 === 0
                            ? 'bg-white hover:bg-emerald-50/40'
                            : 'bg-[#FAFBFB] hover:bg-emerald-50/40'
                        }`}
                      >
                        <td className="border border-slate-300 bg-slate-100/70 px-2 py-2 text-center text-[11px] font-medium text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>

                        <td className="border border-slate-300 px-2 py-2 text-center font-semibold text-slate-900 tabular-nums">
                          {row.seatNumber}
                        </td>

                        <td className="border border-slate-300 px-2 py-2 text-center">
                          <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badgeMap[row.statusKey]}`}>
                            {row.statusKey}
                          </span>
                        </td>

                        <td className={`border border-slate-300 px-3 py-2 ${nameColorCls}`}>
                          {row.isSeatEmpty ? (
                            <span className="italic text-slate-400">Vacant — ready to assign</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailId(st._id)}
                              className="w-full text-left font-medium hover:underline"
                            >
                              {st.name}
                              {row.isNonReserved && (
                                <span className="ml-1.5 rounded bg-slate-800/10 px-1 py-0.5 text-[9px] font-semibold">
                                  NR
                                </span>
                              )}
                            </button>
                          )}
                        </td>

                        {/* Phone Cell */}
                        <td
                          className="relative border border-slate-300 px-3 py-2"
                          onMouseEnter={() => st && setHoveredPhoneId(st._id)}
                          onMouseLeave={() => setHoveredPhoneId(null)}
                        >
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : editingPhoneId === st._id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="tel"
                                autoFocus
                                maxLength={10}
                                value={phoneDraft}
                                onChange={(e) => setPhoneDraft(e.target.value.replace(/\D/g, ''))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') savePhone(st._id);
                                  if (e.key === 'Escape') setEditingPhoneId(null);
                                }}
                                className="h-6 w-24 rounded border border-[#107C41] px-1.5 text-xs outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => savePhone(st._id)}
                                disabled={savingPhone}
                                className="rounded bg-[#107C41] p-1 text-white hover:bg-emerald-800"
                              >
                                <Check size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPhoneId(null)}
                                className="rounded bg-slate-200 p-1 text-slate-700 hover:bg-slate-300"
                              >
                                <X size={11} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-slate-800 tabular-nums">{st.phone || '—'}</span>
                              {hoveredPhoneId === st._id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPhoneId(st._id);
                                    setPhoneDraft(st.phone || '');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 shadow-xs hover:border-[#107C41] hover:text-[#107C41]"
                                >
                                  <Edit3 size={10} /> Edit
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Course / Note */}
                        <td className="border border-slate-300 px-3 py-2 text-slate-600">
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : courseTxt || plainNote ? (
                            <span className="line-clamp-1" title={plainNote || courseTxt}>
                              {courseTxt && <strong className="mr-1 text-slate-800">{courseTxt}</strong>}
                              {plainNote}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {/* Shift Timing */}
                        <td
                          className="relative border border-slate-300 px-3 py-2"
                          onMouseEnter={() => st && !row.isVacated && setHoveredShiftId(st._id)}
                          onMouseLeave={() => setHoveredShiftId(null)}
                        >
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="min-w-0 leading-tight">
                                <span className="block truncate font-medium text-slate-800">
                                  {getShiftTimingText(st)}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {getShiftHoursText(st)}
                                </span>
                              </div>
                              {hoveredShiftId === st._id && can('can_assign_student') && (
                                <button
                                  type="button"
                                  onClick={() => setShiftStudent(st)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 shadow-xs hover:border-blue-500 hover:text-blue-700"
                                >
                                  <SplitSquareVertical size={10} /> Shift
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Monthly Fee */}
                        <td
                          className="relative border border-slate-300 px-3 py-2"
                          onMouseEnter={() => st && setHoveredFeeId(st._id)}
                          onMouseLeave={() => setHoveredFeeId(null)}
                        >
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-semibold text-slate-900 tabular-nums">{feeVal}</span>

                              {hoveredFeeId === st._id && (
                                <div className="flex items-center gap-1 rounded border border-slate-200 bg-white p-0.5 shadow-sm">
                                  {waUrl && (
                                    <a
                                      href={waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Send WhatsApp Reminder"
                                      className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-emerald-700"
                                    >
                                      <MessageCircle size={10} /> WA
                                    </a>
                                  )}
                                  {!row.isVacated && !row.isPending && (
                                    <button
                                      type="button"
                                      onClick={() => setDetailId(st._id)}
                                      title="Renew Fee"
                                      className="inline-flex items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-blue-700"
                                    >
                                      <IndianRupee size={10} /> Renew
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setDetailId(st._id)}
                                    title="Payment History"
                                    className="inline-flex items-center gap-0.5 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-slate-900"
                                  >
                                    <History size={10} />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="border border-slate-300 px-2 py-2 text-center text-slate-600 tabular-nums">
                          {st ? fmtDate(st.join_date) : <span className="text-slate-300">—</span>}
                        </td>

                        <td className="border border-slate-300 px-2 py-2 text-center">
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <div className="flex flex-col items-center leading-tight">
                              <span className="text-slate-800 tabular-nums">{fmtDate(st.expiry_date)}</span>
                              {dueInfo && (
                                <span className={`mt-0.5 rounded border px-1 py-[1px] text-[9px] font-medium ${dueInfo.cls}`}>
                                  {dueInfo.label}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="border border-slate-300 px-2 py-2 text-center">
                          {row.isSeatEmpty ? (
                            <button
                              type="button"
                              onClick={() => setSelectedSeat(row.seat)}
                              className="inline-flex items-center gap-1 rounded bg-[#107C41] px-2 py-1 text-[10px] font-medium text-white hover:bg-emerald-800"
                            >
                              <Plus size={11} /> Assign
                            </button>
                          ) : row.isPending ? (
                            <button
                              type="button"
                              onClick={() => setApproveStudent(st)}
                              className="inline-flex items-center gap-1 rounded bg-orange-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-orange-700"
                            >
                              <CheckCircle2 size={10} /> Approve
                            </button>
                          ) : row.isVacated ? (
                            <button
                              type="button"
                              onClick={() => handleQuickReopen(st)}
                              className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-indigo-700"
                            >
                              <RotateCcw size={10} /> Reopen
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailId(st._id)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:border-slate-500 hover:text-slate-900"
                            >
                              Manage
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </main>

      {/* Modals */}
      {selectedSeat && (
        <SeatModal
          seat={selectedSeat}
          onClose={() => setSelectedSeat(null)}
          onChanged={() => load(true)}
        />
      )}
      {showNonResModal && (
        <SeatModal
          nonReservedMode
          onClose={() => setShowNonResModal(false)}
          onChanged={() => load(true)}
        />
      )}
      {detailId && (
        <StudentDetailModal
          studentId={detailId}
          onClose={() => setDetailId(null)}
          onChanged={() => load(true)}
          onVacated={() => {
            setDetailId(null);
            load(true);
          }}
          onReopenClick={
            can('can_reopen_student')
              ? (detail) => {
                  setDetailId(null);
                  setReopenDetail(detail);
                }
              : null
          }
        />
      )}
      {shiftStudent && (
        <SplitShiftModal
          student={shiftStudent}
          onClose={() => setShiftStudent(null)}
          onSaved={() => load(true)}
        />
      )}
      {approveStudent && (
        <ApprovePaymentModal
          student={approveStudent}
          onClose={() => setApproveStudent(null)}
          onApproved={() => load(true)}
        />
      )}
      {reopenDetail && (
        <ReopenStudentModal
          detail={reopenDetail}
          onClose={() => setReopenDetail(null)}
          onReopened={() => {
            setReopenDetail(null);
            load(true);
          }}
        />
      )}
    </div>
  );
}
