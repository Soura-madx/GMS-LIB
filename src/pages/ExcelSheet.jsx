import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  RefreshCw,
  Send,
  UserPlus,
  MessageCircle,
  Edit3,
  Check,
  X,
  Download,
  Loader2,
  Plus,
  LogOut,
  RotateCcw,
  Settings as SettingsIcon,
  CheckCircle2,
  ClipboardList,
  Pin,
  Trash2,
  ArrowUpDown,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import AdmissionModal from '../components/AdmissionModal.jsx';
import ReopenModal from '../components/ReopenModal.jsx';
import ShiftTimingModal from '../components/ShiftTimingModal.jsx';
import FeeLedgerModal from '../components/FeeLedgerModal.jsx';
import ApproveModal from '../components/ApproveModal.jsx';
import EnquiriesDrawer from '../components/EnquiriesDrawer.jsx';
import SettingsSidebar from '../components/SettingsSidebar.jsx';
import { fmtDate, fmtINR, spaceLabels, waStatusLink } from '../utils.js';
import {
  extractCourseName,
  extractAadharNumber,
  getShiftTimingText,
  getShiftHoursText,
  getNameNumberColorClass,
} from '../utils/studentFormat.js';

function BulkConfirmModal({ busy, onCancel, onConfirm, dueCount }) {
  const [force, setForce] = useState(false);

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Send Bulk WhatsApp Reminders?</h3>
          <button type="button" onClick={onCancel} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">
          Polite renewal reminders will be sent sequentially to eligible expiring/expired students
          {dueCount > 0 ? ` (${dueCount} currently due/expiring).` : '.'}
        </p>
        <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
          <span>Include students already reminded today (force)</span>
        </label>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-xs font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(force)}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#107C41] py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            Send Now
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function ExcelSheet() {
  const { user, library, branches, activeBranchId, selectBranch, logout, can } = useAuth();
  const isOwner = user?.role === 'owner';
  const toast = useToast();
  const labels = spaceLabels(library?.business_type);
  const hasNonRes = Boolean(library?.features?.reserve_non_reserve);
  const waEnabled = Boolean(
    library?.features?.whatsapp_automation || library?.features?.whatsapp_bulk_only
  );

  const [data, setData] = useState(null);
  const [pendingList, setPendingList] = useState([]);
  const [vacatedList, setVacatedList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // all | active | expiring | expired | demo | pending | reserved | non_reserved | free | vacated
  const [sortBy, setSortBy] = useState('default');

  // WhatsApp-style Pin on Reserved Seats (persisted per branch)
  const pinStorageKey = `rf_pinned_seats_${activeBranchId || 'default'}`;
  const [pinnedIds, setPinnedIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(pinStorageKey) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(pinStorageKey) || '[]');
      setPinnedIds(Array.isArray(saved) ? saved : []);
    } catch {
      setPinnedIds([]);
    }
  }, [pinStorageKey]);

  const togglePin = (rowKey) => {
    setPinnedIds((prev) => {
      const exists = prev.includes(rowKey);
      const next = exists ? prev.filter((k) => k !== rowKey) : [rowKey, ...prev];
      localStorage.setItem(pinStorageKey, JSON.stringify(next));
      return next;
    });
  };

  // Modals / Drawers (NO StudentDetailModal!)
  const [admissionSeat, setAdmissionSeat] = useState(null);
  const [showAdmission, setShowAdmission] = useState(false);
  const [reopenStudent, setReopenStudent] = useState(null);
  const [shiftStudent, setShiftStudent] = useState(null);
  const [feeStudent, setFeeStudent] = useState(null);
  const [approveStudent, setApproveStudent] = useState(null);
  const [showEnquiries, setShowEnquiries] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Inline Phone Edit
  const [editingPhoneId, setEditingPhoneId] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  // Vacate confirm inline
  const [vacatingId, setVacatingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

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
          isReserved: true,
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
            student: {
              ...st,
              seat_number: st.seat_number ?? seat.seat_number,
              seat_type: st.seat_type || 'reserved',
            },
            isSeatEmpty: false,
            isReserved: true,
            isPending: st.status === 'pending',
            seatNumber: st.seat_number ?? seat.seat_number,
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
        isReserved: false,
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
        isReserved: st.seat_type !== 'non_reserved',
        isPending: true,
        seatNumber: st.seat_type === 'non_reserved' ? 'NR' : st.seat_number || '-',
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
        isReserved: st.seat_type !== 'non_reserved',
        isVacated: true,
        seatNumber: st.seat_type === 'non_reserved' ? 'NR' : st.seat_number || '-',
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
      pending: pendingRows.length,
      reserved: 0,
      non_reserved: 0,
      free: 0,
      vacated: vacatedRows.length,
    };
    for (const r of activeRows) {
      if (r.isReserved && !r.isSeatEmpty) c.reserved += 1;
      if (r.isNonReserved) c.non_reserved += 1;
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
    const list = source.filter((r) => {
      if (filter === 'reserved') {
        if (!r.isReserved || r.isSeatEmpty) return false;
      } else if (filter === 'non_reserved') {
        if (!r.isNonReserved) return false;
      } else if (filter !== 'all' && filter !== 'vacated' && filter !== 'pending') {
        if (r.statusKey !== filter) return false;
      }

      if (!q) return true;
      if (String(r.seatNumber).toLowerCase().includes(q)) return true;
      if (!r.student) return false;
      const shiftTxt = getShiftTimingText(r.student).toLowerCase();
      const courseTxt = extractCourseName(r.student.notes).toLowerCase();
      const aadharTxt = extractAadharNumber(r.student.notes).toLowerCase();
      return (
        r.student.name?.toLowerCase().includes(q) ||
        String(r.student.phone || '').toLowerCase().includes(q) ||
        shiftTxt.includes(q) ||
        courseTxt.includes(q) ||
        aadharTxt.includes(q)
      );
    });

    const getTimeMs = (val) => {
      if (!val) return null;
      const t = new Date(val).getTime();
      return Number.isNaN(t) ? null : t;
    };

    const getMonthlyFeeNum = (st) => {
      if (!st) return null;
      const fee = Number(st.fee_amount || 0);
      const m = Math.max(1, Number(st.plan_months) || 1);
      return m > 1 ? Math.round(fee / m) : fee;
    };

    const getSeatNum = (r) => {
      const n = Number(r.seatNumber);
      return Number.isFinite(n) ? n : null;
    };

    // Sort pinned reserved seats to top (WhatsApp Pin behavior), then apply selected sort
    return [...list].sort((a, b) => {
      const aPin = pinnedIds.includes(a.rowKey) ? 0 : 1;
      const bPin = pinnedIds.includes(b.rowKey) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;

      if (sortBy === 'default') return 0;

      // Keep vacant rows at the bottom for student-field sorts
      if (sortBy !== 'seat_asc' && sortBy !== 'seat_desc') {
        if (!a.student && !b.student) return 0;
        if (!a.student) return 1;
        if (!b.student) return -1;
      }

      if (sortBy === 'join_desc' || sortBy === 'join_asc') {
        const ta = getTimeMs(a.student?.join_date);
        const tb = getTimeMs(b.student?.join_date);
        if (ta === null && tb === null) return 0;
        if (ta === null) return 1;
        if (tb === null) return -1;
        return sortBy === 'join_desc' ? tb - ta : ta - tb;
      }

      if (sortBy === 'expiry_asc' || sortBy === 'expiry_desc') {
        const ta = getTimeMs(a.student?.expiry_date);
        const tb = getTimeMs(b.student?.expiry_date);
        if (ta === null && tb === null) return 0;
        if (ta === null) return 1;
        if (tb === null) return -1;
        return sortBy === 'expiry_asc' ? ta - tb : tb - ta;
      }

      if (sortBy === 'name_asc' || sortBy === 'name_desc') {
        const na = String(a.student?.name || '').toLowerCase();
        const nb = String(b.student?.name || '').toLowerCase();
        return sortBy === 'name_asc' ? na.localeCompare(nb) : nb.localeCompare(na);
      }

      if (sortBy === 'fee_desc' || sortBy === 'fee_asc') {
        const fa = getMonthlyFeeNum(a.student) ?? 0;
        const fb = getMonthlyFeeNum(b.student) ?? 0;
        return sortBy === 'fee_desc' ? fb - fa : fa - fb;
      }

      if (sortBy === 'seat_asc' || sortBy === 'seat_desc') {
        const sa = getSeatNum(a);
        const sb = getSeatNum(b);
        if (sa === null && sb === null) return 0;
        if (sa === null) return 1;
        if (sb === null) return -1;
        return sortBy === 'seat_asc' ? sa - sb : sb - sa;
      }

      return 0;
    });
  }, [activeRows, pendingRows, vacatedRows, filter, search, pinnedIds, sortBy]);

  const savePhone = async (studentId) => {
    const clean = phoneDraft.replace(/\D/g, '');
    if (clean.length !== 10) return toast.err('Enter a valid 10-digit mobile number');
    setSavingPhone(true);
    try {
      await api(`/students/${studentId}`, {
        method: 'PUT',
        body: { phone: clean },
      });
      toast.ok('Phone updated');
      setEditingPhoneId(null);
      setPhoneDraft('');
      await load(true);
    } catch (e) {
      toast.err(e.message || 'Could not update phone');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleVacate = async (st) => {
    if (!window.confirm(`Vacate ${st.name}? They will move to the Vacated list for Reopen.`)) return;
    setVacatingId(st._id);
    try {
      await api(`/students/${st._id}/vacate`, { method: 'POST' });
      toast.ok(`${st.name} vacated`);
      await load(true);
    } catch (err) {
      toast.err(err.message);
    } finally {
      setVacatingId(null);
    }
  };

  const handleDelete = async (st) => {
    if (!isOwner) return;
    if (!window.confirm(`Permanently DELETE ${st.name}?\n\nThis will erase the student and their payment records permanently.`)) return;
    setDeletingId(st._id);
    try {
      await api(`/students/${st._id}`, { method: 'DELETE' });
      toast.ok(`${st.name} permanently deleted`);
      await load(true);
    } catch (err) {
      toast.err(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const executeBulk = async (force = false) => {
    setBulkBusy(true);
    try {
      const r = await api('/whatsapp/bulk-remind', {
        method: 'POST',
        body: { branch_id: activeBranchId, force },
      });
      setShowBulkConfirm(false);
      if (r.skipped) toast.warn(`Skipped: ${r.reason || 'Could not run'}`);
      else toast.ok(`Bulk WA done: ${r.sent ?? 0} sent, ${r.failed ?? 0} failed`);
    } catch (e) {
      toast.err(e.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const exportCSV = () => {
    const header = [
      'SN',
      'Seat Number',
      'Student Name',
      'Phone',
      'Course Name',
      'Shift Timing',
      'Shift Slot',
      'Monthly Fee',
      'Join Date',
      'Expiry Date',
      'Aadhar Number',
    ];
    const lines = [header.join(',')];
    filteredRows.forEach((r, idx) => {
      const st = r.student;
      lines.push(
        [
          idx + 1,
          r.seatNumber,
          st ? `"${String(st.name || '').replace(/"/g, '""')}"` : '"VACANT"',
          st?.phone || '',
          st ? `"${extractCourseName(st.notes).replace(/"/g, '""')}"` : '',
          st ? `"${getShiftTimingText(st).replace(/"/g, '""')}"` : '',
          st ? getShiftHoursText(st) : '',
          st ? Number(st.fee_amount || 0) : '',
          st?.join_date ? fmtDate(st.join_date) : '',
          st?.expiry_date ? fmtDate(st.expiry_date) : '',
          st ? extractAadharNumber(st.notes) : '',
        ].join(',')
      );
    });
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

  const dueCount = counts.expiring + counts.expired;

  const filterButtons = [
    { k: 'all', label: 'All', count: counts.all, activeCls: 'bg-slate-900 text-white' },
    { k: 'active', label: 'Active', count: counts.active, activeCls: 'bg-emerald-600 text-white' },
    { k: 'expiring', label: 'Expiring', count: counts.expiring, activeCls: 'bg-amber-500 text-white' },
    { k: 'expired', label: 'Expired', count: counts.expired, activeCls: 'bg-rose-600 text-white' },
    ...(library?.demo_enabled !== false || counts.demo > 0
      ? [{ k: 'demo', label: 'Demo', count: counts.demo, activeCls: 'bg-sky-600 text-white' }]
      : []),
    { k: 'pending', label: 'Pending', count: counts.pending, activeCls: 'bg-orange-600 text-white' },
    ...(hasNonRes
      ? [
          { k: 'reserved', label: 'Reserved', count: counts.reserved, activeCls: 'bg-teal-700 text-white' },
          { k: 'non_reserved', label: 'Non-Reserved', count: counts.non_reserved, activeCls: 'bg-purple-700 text-white' },
        ]
      : []),
    { k: 'free', label: 'Vacant', count: counts.free, activeCls: 'bg-slate-600 text-white' },
    { k: 'vacated', label: 'Vacated', count: counts.vacated, activeCls: 'bg-indigo-600 text-white' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F4F6] text-slate-900">
      {/* Top Single-Dashboard Excel Header (NO Navbar!) */}
      <header className="sticky top-0 z-30 border-b border-slate-300 bg-[#107C41] text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          {/* Left: Library Name + Branch Selection */}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-sm font-bold tracking-tight sm:text-base">
              {library?.name || 'ReadFlix Pro'}
            </h1>

            {branches.length > 0 && (
              <select
                value={activeBranchId}
                onChange={(e) => selectBranch(e.target.value)}
                aria-label="Branch"
                className="h-8 rounded border border-white/30 bg-white/15 px-2 text-xs font-medium text-white outline-none"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id} className="text-slate-900">
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Right: One Tap Bulk Message, Add Admission, Enquiry, Settings Icon, CSV, Refresh, Logout */}
          <div className="flex flex-wrap items-center gap-1.5">
            {waEnabled && can('can_send_bulk_wa') && (
              <button
                type="button"
                onClick={() => setShowBulkConfirm(true)}
                disabled={bulkBusy}
                className="flex h-8 items-center gap-1.5 rounded bg-emerald-900/50 px-2.5 text-xs font-semibold hover:bg-emerald-900/75 disabled:opacity-60"
              >
                {bulkBusy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                <span>Bulk Message</span>
                {dueCount > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 text-[10px]">{dueCount}</span>
                )}
              </button>
            )}

            {can('can_assign_student') && (
              <button
                type="button"
                onClick={() => {
                  setAdmissionSeat(null);
                  setShowAdmission(true);
                }}
                className="flex h-8 items-center gap-1.5 rounded bg-white px-3 text-xs font-semibold text-[#107C41] shadow-xs hover:bg-emerald-50"
              >
                <UserPlus size={13} />
                <span>Add Admission</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowEnquiries(true)}
              className="flex h-8 items-center gap-1.5 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
            >
              <ClipboardList size={13} />
              <span>Enquiry</span>
            </button>

            <button
              type="button"
              onClick={exportCSV}
              className="flex h-8 items-center gap-1 rounded bg-white/15 px-2.5 text-xs font-medium hover:bg-white/25"
              title="Export CSV"
            >
              <Download size={13} />
            </button>

            <button
              type="button"
              onClick={() => load(true)}
              disabled={refreshing}
              className="flex h-8 items-center justify-center rounded bg-white/15 px-2.5 text-xs hover:bg-white/25"
              title="Refresh"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>

            {can('can_edit_settings') && (
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="flex h-8 items-center justify-center rounded bg-white/15 px-2.5 text-xs hover:bg-white/25"
                title="Settings"
              >
                <SettingsIcon size={14} />
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="flex h-8 items-center justify-center rounded border border-white/25 bg-black/15 px-2.5 text-xs hover:bg-rose-600"
              title="Logout"
            >
              <LogOut size={13} />
            </button>
          </div>
        </div>

        {/* All Filters + Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-white px-3 py-1.5 text-slate-800">
          <div className="flex flex-wrap items-center gap-1">
            {filterButtons.map((tab) => {
              const active = filter === tab.k;
              return (
                <button
                  key={tab.k}
                  type="button"
                  onClick={() => setFilter(tab.k)}
                  className={`flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? `${tab.activeCls} border-transparent`
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded px-1 text-[10px] tabular-nums ${
                      active ? 'bg-white/25' : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <div className="relative flex items-center">
              <ArrowUpDown
                size={12}
                className="pointer-events-none absolute left-2 text-slate-500"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort rows"
                className="h-7 rounded border border-slate-300 bg-slate-50 pl-6 pr-2 text-xs font-medium text-slate-700 outline-none focus:border-[#107C41] focus:bg-white"
              >
                <option value="default">Sort: Default</option>
                <option value="join_desc">Join Date (Newest First)</option>
                <option value="join_asc">Join Date (Oldest First)</option>
                <option value="expiry_asc">Expiry (Overdue / Soonest)</option>
                <option value="expiry_desc">Expiry (Latest First)</option>
                <option value="name_asc">Name (A → Z)</option>
                <option value="name_desc">Name (Z → A)</option>
                <option value="fee_desc">Fee (High → Low)</option>
                <option value="fee_asc">Fee (Low → High)</option>
                <option value="seat_asc">Seat # (Low → High)</option>
                <option value="seat_desc">Seat # (High → Low)</option>
              </select>
            </div>

            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search seat, name, phone, course..."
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
        </div>
      </header>

      {/* Main Excel Sheet Table (ONLY Clean Label Names in Headers!) */}
      <main className="flex-1 overflow-auto p-2 sm:p-3">
        <div className="overflow-x-auto rounded border border-slate-300 bg-white shadow-sm">
          {loading ? (
            <div className="flex items-center justify-center py-24 text-sm text-slate-500">
              <Loader2 className="mr-2 animate-spin text-[#107C41]" size={18} />
              Loading sheet...
            </div>
          ) : (
            <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
              <thead>
                <tr className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  <th className="w-10 border border-slate-300 px-2 py-2 text-center">S.N.</th>
                  <th className="w-24 border border-slate-300 px-2 py-2 text-center">Seat Number</th>
                  <th className="min-w-[160px] border border-slate-300 px-3 py-2">Student Name</th>
                  <th className="min-w-[140px] border border-slate-300 px-3 py-2">Phone</th>
                  <th className="min-w-[110px] border border-slate-300 px-3 py-2">Course Name</th>
                  <th className="min-w-[155px] border border-slate-300 px-3 py-2">Shift Timing</th>
                  <th className="w-20 border border-slate-300 px-2 py-2 text-center">Shift Slot</th>
                  <th className="w-28 border border-slate-300 px-3 py-2 text-right">Monthly Fee</th>
                  <th className="w-24 border border-slate-300 px-2 py-2 text-center">Join Date</th>
                  <th className="w-28 border border-slate-300 px-2 py-2 text-center">Expiry Date</th>
                  <th className="w-32 border border-slate-300 px-2 py-2 text-center">Aadhar Number</th>
                  <th className="w-20 border border-slate-300 px-2 py-2 text-center">WhatsApp</th>
                  <th className="w-28 border border-slate-300 px-2 py-2 text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="border border-slate-200 py-14 text-center text-slate-400">
                      No records found.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => {
                    const st = row.student;
                    const isPinned = pinnedIds.includes(row.rowKey);
                    // Color code ONLY on Name (non-editable) & Phone number
                    const namePhoneCls = st ? getNameNumberColorClass(st) : '';
                    const courseTxt = st ? extractCourseName(st.notes) : '';
                    const aadharTxt = st ? extractAadharNumber(st.notes) : '';
                    const waUrl = st ? waStatusLink(st, library, null) : '';

                    return (
                      <tr
                        key={row.rowKey}
                        className={`${
                          isPinned
                            ? 'bg-emerald-50/35'
                            : idx % 2 === 0
                            ? 'bg-white'
                            : 'bg-[#FAFBFB]'
                        } hover:bg-slate-50`}
                      >
                        {/* 1. S.N. */}
                        <td className="border border-slate-300 bg-slate-100/70 px-2 py-2 text-center text-[11px] font-medium text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>

                        {/* 2. Seat Number (Physical) + WhatsApp-style Pin on Reserved Seats */}
                        <td className="border border-slate-300 px-2 py-2 text-center font-semibold text-slate-900 tabular-nums">
                          <div className="flex items-center justify-center gap-1">
                            {row.isReserved && !row.isVacated && (
                              <button
                                type="button"
                                onClick={() => togglePin(row.rowKey)}
                                title={isPinned ? 'Unpin seat' : 'Pin reserved seat to top'}
                                className={`rounded p-0.5 transition ${
                                  isPinned
                                    ? 'text-[#107C41]'
                                    : 'text-slate-300 hover:text-slate-600'
                                }`}
                              >
                                <Pin size={12} className={isPinned ? 'fill-[#107C41]' : ''} />
                              </button>
                            )}
                            <span>{row.seatNumber}</span>
                          </div>
                        </td>

                        {/* 3. Student Name (Color-coded, NOT editable!) */}
                        <td className={`border border-slate-300 px-3 py-2 ${namePhoneCls}`}>
                          {row.isSeatEmpty ? (
                            <span className="italic text-slate-400">Vacant</span>
                          ) : (
                            <span className="block truncate">{st.name}</span>
                          )}
                        </td>

                        {/* 4. Phone (Color-coded + Inline Edit) */}
                        <td className={`group border border-slate-300 px-3 py-2 ${namePhoneCls}`}>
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
                                className="h-6 w-24 rounded border border-[#107C41] bg-white px-1.5 text-xs text-slate-900 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => savePhone(st._id)}
                                disabled={savingPhone}
                                className="rounded bg-[#107C41] p-1 text-white"
                              >
                                <Check size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPhoneId(null)}
                                className="rounded bg-white p-1 text-slate-700"
                              >
                                <X size={11} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-mono tabular-nums">{st.phone || '—'}</span>
                              {can('can_assign_student') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPhoneId(st._id);
                                    setPhoneDraft(st.phone || '');
                                  }}
                                  className="rounded bg-white/80 p-1 text-slate-600 opacity-0 shadow-2xs transition group-hover:opacity-100 hover:text-[#107C41]"
                                  title="Edit phone"
                                >
                                  <Edit3 size={11} />
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* 5. Course Name */}
                        <td className="border border-slate-300 px-3 py-2 text-slate-700">
                          {courseTxt || <span className="text-slate-300">—</span>}
                        </td>

                        {/* 6. Shift Timing (Click -> ShiftTimingModal with Split Shift ONLY) */}
                        <td className="border border-slate-300 px-3 py-2">
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <button
                              type="button"
                              disabled={row.isVacated || !can('can_assign_student')}
                              onClick={() => setShiftStudent(st)}
                              className="w-full text-left font-medium text-slate-800 hover:text-[#107C41] hover:underline disabled:cursor-default disabled:no-underline"
                            >
                              {getShiftTimingText(st)}
                            </button>
                          )}
                        </td>

                        {/* 7. Shift Slot */}
                        <td className="border border-slate-300 px-2 py-2 text-center font-medium text-slate-700 tabular-nums">
                          {st ? getShiftHoursText(st) : <span className="text-slate-300">—</span>}
                        </td>

                        {/* 8. Monthly Fee (Click -> 12-Month Fee Ledger Modal + Year + Renew) */}
                        <td className="border border-slate-300 px-3 py-2 text-right">
                          {!st ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setFeeStudent(st)}
                              className="font-semibold text-slate-900 tabular-nums hover:text-[#107C41] hover:underline"
                            >
                              {fmtINR(Number(st.plan_months) > 1 ? Math.round(Number(st.fee_amount || 0) / Number(st.plan_months)) : Number(st.fee_amount || 0))}
                            </button>
                          )}
                        </td>

                        {/* 9. Join Date */}
                        <td className="border border-slate-300 px-2 py-2 text-center text-slate-600 tabular-nums">
                          {st ? fmtDate(st.join_date) : <span className="text-slate-300">—</span>}
                        </td>

                        {/* 10. Expiry Date */}
                        <td className="border border-slate-300 px-2 py-2 text-center text-slate-800 tabular-nums">
                          {st ? fmtDate(st.expiry_date) : <span className="text-slate-300">—</span>}
                        </td>

                        {/* 11. Aadhar Number */}
                        <td className="border border-slate-300 px-2 py-2 text-center font-mono text-slate-700 tabular-nums">
                          {aadharTxt || <span className="text-slate-300">—</span>}
                        </td>

                        {/* 12. WhatsApp Button */}
                        <td className="border border-slate-300 px-2 py-2 text-center">
                          {st && waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <MessageCircle size={11} className="mr-1" /> WA
                            </a>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {/* 13. Actions */}
                        <td className="border border-slate-300 px-2 py-2 text-center">
                          {row.isSeatEmpty ? (
                            can('can_assign_student') ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdmissionSeat(row.seat);
                                  setShowAdmission(true);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-[#107C41] px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                              >
                                <Plus size={11} /> Assign
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )
                          ) : row.isVacated ? (
                            can('can_reopen_student') ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setReopenStudent(st)}
                                  className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
                                >
                                  <RotateCcw size={10} /> Reopen
                                </button>
                                {isOwner && (
                                  <button
                                    type="button"
                                    disabled={deletingId === st._id}
                                    onClick={() => handleDelete(st)}
                                    className="rounded border border-rose-300 bg-rose-50 p-1 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                                    title="Delete Permanently"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </div>
                            ) : isOwner ? (
                              <button
                                type="button"
                                disabled={deletingId === st._id}
                                onClick={() => handleDelete(st)}
                                className="rounded border border-rose-300 bg-rose-50 p-1 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                                title="Delete Permanently"
                              >
                                <Trash2 size={11} />
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )
                          ) : row.isPending ? (
                            <div className="flex items-center justify-center gap-1">
                              {isOwner ? (
                                <button
                                  type="button"
                                  onClick={() => setApproveStudent(st)}
                                  className="inline-flex items-center gap-0.5 rounded bg-orange-600 px-1.5 py-1 text-[10px] font-semibold text-white hover:bg-orange-700"
                                >
                                  <CheckCircle2 size={10} /> Approve
                                </button>
                              ) : (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Pending
                                </span>
                              )}
                              {isOwner && (
                                <button
                                  type="button"
                                  disabled={deletingId === st._id}
                                  onClick={() => handleDelete(st)}
                                  className="rounded border border-rose-300 bg-rose-50 p-1 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                                  title="Delete Permanently"
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          ) : can('can_vacate_student') || isOwner ? (
                            <div className="flex items-center justify-center gap-1">
                              {can('can_vacate_student') && (
                                <button
                                  type="button"
                                  disabled={vacatingId === st._id}
                                  onClick={() => handleVacate(st)}
                                  className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  {vacatingId === st._id ? '...' : 'Vacate'}
                                </button>
                              )}
                              {isOwner && (
                                <button
                                  type="button"
                                  disabled={deletingId === st._id}
                                  onClick={() => handleDelete(st)}
                                  className="rounded border border-rose-300 bg-rose-50 p-1 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-50"
                                  title="Delete Permanently"
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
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

      {/* Modals & Sidebars (ZERO StudentDetailModal!) */}
      {showAdmission && (
        <AdmissionModal
          seats={data?.seats || []}
          initialSeat={admissionSeat}
          onClose={() => {
            setShowAdmission(false);
            setAdmissionSeat(null);
          }}
          onSuccess={() => load(true)}
        />
      )}

      {reopenStudent && (
        <ReopenModal
          student={reopenStudent}
          seats={data?.seats || []}
          onClose={() => setReopenStudent(null)}
          onReopened={() => load(true)}
        />
      )}

      {shiftStudent && (
        <ShiftTimingModal
          student={shiftStudent}
          onClose={() => setShiftStudent(null)}
          onSaved={() => load(true)}
        />
      )}

      {feeStudent && (
        <FeeLedgerModal
          student={feeStudent}
          onClose={() => setFeeStudent(null)}
          onRenewed={() => load(true)}
          onOpenShift={(st) => {
            setFeeStudent(null);
            setShiftStudent(st);
          }}
        />
      )}

      {approveStudent && (
        <ApproveModal
          student={approveStudent}
          onClose={() => setApproveStudent(null)}
          onApproved={() => load(true)}
        />
      )}

      {showEnquiries && <EnquiriesDrawer onClose={() => setShowEnquiries(false)} />}

      {showSettings && (
        <SettingsSidebar
          onClose={() => setShowSettings(false)}
          onSeatsUpdated={() => load(true)}
        />
      )}

      {showBulkConfirm && (
        <BulkConfirmModal
          busy={bulkBusy}
          dueCount={dueCount}
          onCancel={() => setShowBulkConfirm(false)}
          onConfirm={executeBulk}
        />
      )}
    </div>
  );
}