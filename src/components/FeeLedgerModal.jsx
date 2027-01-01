import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Loader2,
  IndianRupee,
  RefreshCw,
  CheckCircle2,
  Calendar,
  Clock,
  Edit3,
  Check,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from './Toast.jsx';
import { addMonthsInput, applyOffer, calculateLateFine, fmtDate, fmtINR } from '../utils.js';
import SplitPaymentInput, { EMPTY_SPLITS, evaluateSplits } from './SplitPaymentInput.jsx';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_PRESETS = [1, 2, 3, 6, 12];

function getMonthlyFee(student) {
  const fee = Number(student?.fee_amount || 0);
  const m = Math.max(1, Number(student?.plan_months) || 1);
  return m > 1 ? Math.round(fee / m) : fee;
}

function toDateInput(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function FeeLedgerModal({ student, onClose, onRenewed, onOpenShift }) {
  const { user, library, can } = useAuth();
  const isOwner = user?.role === 'owner';
  const toast = useToast();

  const monthlyFee = getMonthlyFee(student);
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  // Renew state
  const [showRenew, setShowRenew] = useState(false);
  const [months, setMonths] = useState(1);
  const [renewStartDate, setRenewStartDate] = useState('');
  const [renewExpiryDate, setRenewExpiryDate] = useState('');
  const [offerIdx, setOfferIdx] = useState('');
  const [amount, setAmount] = useState(String(monthlyFee));
  const [lateFee, setLateFee] = useState(() => String(calculateLateFine(student, library)));
  const [mode, setMode] = useState('Cash');
  const [paymentSplits, setPaymentSplits] = useState(EMPTY_SPLITS);
  const [busy, setBusy] = useState(false);

  // Edit Payment History state
  const [editingPaymentId, setEditingPaymentId] = useState(null);
  const [editDraft, setEditDraft] = useState({
    amount: '',
    months: '1',
    payment_mode: 'Cash',
    join_date: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api(`/students/${student._id}/details`);
      setPayments(res.payments || []);
    } catch (err) {
      toast.err(err.message || 'Could not load payment ledger');
    } finally {
      setLoading(false);
    }
  }, [student._id]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // Map 12 months for selected year (billing start date + multi-month split + exact cycle date)
  const monthGrid = useMemo(() => {
    const grid = MONTHS.map((label, mIdx) => ({
      label,
      mIdx,
      payments: [],
      total: 0,
      cycleDate: null,
    }));

    for (const p of payments) {
      const mCount = Math.max(1, Number(p.months) || 1);
      const totalAmt = Number(p.amount || 0);
      const baseAmt = Math.floor(totalAmt / mCount);
      const remainder = totalAmt - baseAmt * mCount;

      let startDt = null;
      if ((p.type === 'join' || p.type === 'reopen') && p.join_date) {
        startDt = new Date(p.join_date);
      } else if (p.type === 'renew' && p.expiry_date) {
        startDt = new Date(p.expiry_date);
        startDt.setMonth(startDt.getMonth() - mCount);
      } else {
        startDt = new Date(p.paid_at || p.createdAt);
      }

      if (Number.isNaN(startDt.getTime())) continue;

      for (let i = 0; i < mCount; i++) {
        const targetMonth = startDt.getMonth() + i;
        const slotDt = new Date(startDt.getFullYear(), targetMonth, startDt.getDate());
        const normalizedMonth = ((targetMonth % 12) + 12) % 12;
        if (slotDt.getMonth() !== normalizedMonth) {
          slotDt.setDate(0);
        }

        if (slotDt.getFullYear() === year) {
          const cell = grid[slotDt.getMonth()];
          cell.total += i === 0 ? baseAmt + remainder : baseAmt;
          cell.cycleDate = slotDt;
          cell.payments.push(p);
        }
      }
    }

    return grid;
  }, [payments, year]);

  const yearTotal = useMemo(() => monthGrid.reduce((s, m) => s + m.total, 0), [monthGrid]);

  const safeMonths = Math.max(1, Number(months) || 1);
  const baseTotal = monthlyFee * safeMonths;
  const offers = library?.offers || [];

  const evaluatedOffers = useMemo(
    () =>
      offers.map((o, idx) => {
        const minM = Number(o.min_months || 1);
        const slotHrs = Number(o.hours || 0);
        let reason = '';
        if (o.new_only) reason = 'New admissions only';
        else if (slotHrs > 0 && slotHrs !== Number(student.duration_hours || 12)) reason = `Only ${slotHrs}h`;
        else if (safeMonths < minM) reason = `Min ${minM} mo`;
        const calc = applyOffer(baseTotal, o);
        return { idx, offer: o, eligible: !reason, reason, finalPrice: calc.total };
      }),
    [offers, student.duration_hours, safeMonths, baseTotal]
  );

  const selectedOffer =
    offerIdx !== ''
      ? evaluatedOffers.find((e) => String(e.idx) === String(offerIdx) && e.eligible) || null
      : null;

  useEffect(() => {
    setAmount(String(selectedOffer ? selectedOffer.finalPrice : baseTotal));
  }, [baseTotal, selectedOffer?.idx, selectedOffer?.finalPrice]);

  const renewTotal = Math.max(0, Number(amount) || 0) + Math.max(0, Number(lateFee) || 0);
  const splitCheck = evaluateSplits(isOwner ? mode : 'Cash', paymentSplits, renewTotal);

  const handleRenew = async (e) => {
    e.preventDefault();
    if (!renewStartDate) {
      return toast.err('Please select a Renew Date.');
    }
    if (!renewExpiryDate) {
      return toast.err('Please select an Expiry Date.');
    }
    if (isOwner && mode === 'Split' && !splitCheck.valid) {
      return toast.err(`Split payment must use at least 2 modes and total ${fmtINR(renewTotal)}.`);
    }
    setBusy(true);
    try {
      const feeNum = Math.max(0, Number(amount) || 0);
      const lateNum = Math.max(0, Number(lateFee) || 0);
      const discountAmount = Math.max(0, baseTotal - feeNum);
      const res = await api(`/students/${student._id}/renew`, {
        method: 'POST',
        body: {
          months: safeMonths,
          amount: feeNum,
          late_fee: lateNum,
          payment_mode: splitCheck.payment_mode,
          ...(splitCheck.payment_splits ? { payment_splits: splitCheck.payment_splits } : {}),
          offer_label: selectedOffer?.offer?.label || '',
          discount_amount: discountAmount,
          join_date: renewStartDate,
          expiry_date: renewExpiryDate,
        },
      });
      toast.ok(
        !isOwner
          ? 'Renew submitted as Pending for Owner approval!'
          : res.receipt_sent
          ? 'Renewed & WhatsApp receipt sent!'
          : 'Fee renewed successfully!'
      );
      setShowRenew(false);
      setRenewStartDate('');
      setRenewExpiryDate('');
      setPaymentSplits(EMPTY_SPLITS);
      await loadHistory();
      onRenewed();
    } catch (err) {
      toast.err(err.message || 'Renewal failed');
    } finally {
      setBusy(false);
    }
  };

  const startEditPayment = (p) => {
    setEditingPaymentId(p._id || p.id);
    setEditDraft({
      amount: String(p.amount ?? 0),
      months: String(p.months ?? 1),
      payment_mode: p.payment_mode || 'Cash',
      join_date: toDateInput(p.join_date || p.paid_at || p.createdAt),
    });
  };

  const saveEditPayment = async (p) => {
    const pid = p._id || p.id;
    const mCount = Math.max(1, Math.min(24, Number(editDraft.months) || 1));
    const amt = Math.max(0, Number(editDraft.amount) || 0);

    // Recalculate expiry_date from selected billing start date + months
    let nextExpiry = p.expiry_date || null;
    if (editDraft.join_date) {
      const dt = new Date(editDraft.join_date);
      if (!Number.isNaN(dt.getTime())) {
        dt.setMonth(dt.getMonth() + mCount);
        nextExpiry = toDateInput(dt);
      }
    }

    setSavingEdit(true);
    try {
      await api(`/payments/${pid}`, {
        method: 'PUT',
        body: {
          amount: amt,
          months: mCount,
          payment_mode: editDraft.payment_mode,
          join_date: editDraft.join_date || undefined,
          expiry_date: nextExpiry || undefined,
        },
      });
      toast.ok('Payment history updated!');
      setEditingPaymentId(null);
      await loadHistory();
      onRenewed();
    } catch (err) {
      toast.err(err.message || 'Could not update payment');
    } finally {
      setSavingEdit(false);
    }
  };

  const canRenew = student.status === 'active' && can('can_renew_fee');
  const canChangeShift = student.status !== 'vacated' && can('can_assign_student') && typeof onOpenShift === 'function';
  const yearOptions = [currentYear - 1, currentYear, currentYear + 1, currentYear + 2];

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#107C41] px-5 py-3.5 text-white">
          <div>
            <h3 className="text-sm font-semibold">{student.name}</h3>
            <p className="text-[11px] text-emerald-100">
              {student.seat_type === 'non_reserved' ? 'Non-Reserved' : `Seat #${student.seat_number}`} ·
              Monthly Fee: {fmtINR(monthlyFee)} · Valid Till: {fmtDate(student.expiry_date)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-8 rounded border border-white/30 bg-white/15 px-2 text-xs font-semibold text-white outline-none"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y} className="text-slate-900">
                  {y}
                </option>
              ))}
            </select>
            <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/15">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* 12 Months Column Grid */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Calendar size={13} /> {year} Monthly Fee Sheet (12 Months)
              </span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {year} Total: {fmtINR(yearTotal)}
              </span>
            </div>

            {loading ? (
              <div className="flex justify-center py-10">
                <Loader2 size={20} className="animate-spin text-[#107C41]" />
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {monthGrid.map((m) => {
                  const paid = m.total > 0;
                  const latest = m.payments[0];
                  return (
                    <div
                      key={m.label}
                      className={`rounded-lg border p-2.5 text-center transition ${
                        paid
                          ? 'border-emerald-300 bg-emerald-50/70'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <p className="text-[11px] font-bold uppercase text-slate-600">{m.label}</p>
                      {paid ? (
                        <div className="mt-1 space-y-0.5">
                          <p className="flex items-center justify-center gap-0.5 text-xs font-bold text-emerald-700 tabular-nums">
                            <CheckCircle2 size={11} /> {fmtINR(m.total)}
                          </p>
                          <p className="text-[10px] text-slate-500">{[...new Set(m.payments.map((x) => x.payment_mode).filter(Boolean))].join('+')}</p>
                          <p className="text-[9px] text-slate-400 tabular-nums">
                            {fmtDate(m.cycleDate || latest?.paid_at)}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-[10px] text-slate-400">—</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Renew + Change Shift Actions */}
          {(canRenew || canChangeShift) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              {!showRenew ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-800">Renew / Shift Timing</p>
                    <p className="text-[11px] text-slate-500">
                      Collect renewal fee or update student shift timing
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canChangeShift && (
                      <button
                        type="button"
                        onClick={() => onOpenShift(student)}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Clock size={13} /> Change Shift
                      </button>
                    )}
                    {canRenew && (
                      <button
                        type="button"
                        onClick={() => setShowRenew(true)}
                        className="flex items-center gap-1.5 rounded-lg bg-[#107C41] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <RefreshCw size={13} /> Renew Now
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRenew} className="space-y-3">
                  {!isOwner && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                      Staff Renew: Entry will move to <strong>Pending</strong> until Owner approves.
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {isOwner ? 'Collect Renewal Fee' : 'Submit Pending Renewal'}
                    </span>
                    <div className="flex items-center gap-2">
                      {canChangeShift && (
                        <button
                          type="button"
                          onClick={() => onOpenShift(student)}
                          className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Clock size={11} /> Shift Timing
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowRenew(false)}
                        className="text-[11px] text-slate-500 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {MONTH_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMonths(m);
                          if (renewStartDate) setRenewExpiryDate(addMonthsInput(renewStartDate, m));
                        }}
                        className={`rounded border px-2.5 py-1 font-medium ${
                          safeMonths === m
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {m} mo
                      </button>
                    ))}
                  </div>

                  {evaluatedOffers.length > 0 && (
                    <select
                      value={offerIdx}
                      onChange={(e) => setOfferIdx(e.target.value)}
                      className="h-9 w-full rounded border border-slate-300 bg-white px-2.5"
                    >
                      <option value="">No offer ({fmtINR(baseTotal)})</option>
                      {evaluatedOffers.map(({ idx, offer, eligible, reason, finalPrice }) => (
                        <option key={idx} value={String(idx)} disabled={!eligible}>
                          {offer.label} — {eligible ? fmtINR(finalPrice) : reason}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">Fee (₹)</label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="h-9 w-full rounded border border-slate-300 bg-white px-2 font-semibold"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">Late Fine (₹)</label>
                      <input
                        type="number"
                        min={0}
                        value={lateFee}
                        onChange={(e) => setLateFee(e.target.value)}
                        className="h-9 w-full rounded border border-slate-300 bg-white px-2"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">Mode</label>
                      <select
                        value={mode}
                        onChange={(e) => setMode(e.target.value)}
                        className="h-9 w-full rounded border border-slate-300 bg-white px-2"
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Bank">Bank</option>
                        {isOwner && <option value="Split">Split</option>}
                      </select>
                    </div>
                  </div>

                  {isOwner && mode === 'Split' && (
                    <SplitPaymentInput
                      totalAmount={renewTotal}
                      splits={paymentSplits}
                      onChange={setPaymentSplits}
                    />
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">Renew Start Date *</label>
                      <input
                        type="date"
                        required
                        value={renewStartDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRenewStartDate(val);
                          if (val) setRenewExpiryDate(addMonthsInput(val, safeMonths));
                          else setRenewExpiryDate('');
                        }}
                        className="h-9 w-full rounded border border-slate-300 bg-white px-2"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">New Expiry Date *</label>
                      <input
                        type="date"
                        required
                        value={renewExpiryDate}
                        onChange={(e) => setRenewExpiryDate(e.target.value)}
                        className="h-9 w-full rounded border border-slate-300 bg-white px-2"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy || (isOwner && mode === 'Split' && !splitCheck.valid)}
                    className={`flex h-9 w-full items-center justify-center gap-1.5 rounded-lg font-semibold text-white disabled:opacity-60 ${
                      isOwner ? 'bg-[#107C41] hover:bg-emerald-800' : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <IndianRupee size={14} />}
                    {isOwner
                      ? `Confirm Renew · ${fmtINR((Number(amount) || 0) + (Number(lateFee) || 0))}`
                      : `Submit Pending Renew · ${fmtINR((Number(amount) || 0) + (Number(lateFee) || 0))}`}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Editable Payment History */}
          {!loading && payments.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <p className="font-semibold text-slate-700">Payment History (Edit if wrong month/amount)</p>
              <div className="space-y-1.5">
                {payments.map((p) => {
                  const pid = p._id || p.id;
                  const isEditing = editingPaymentId === pid;
                  return (
                    <div
                      key={pid}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div>
                              <label className="mb-0.5 block text-[10px] text-slate-500">Amount (₹)</label>
                              <input
                                type="number"
                                min={0}
                                value={editDraft.amount}
                                onChange={(e) => setEditDraft((d) => ({ ...d, amount: e.target.value }))}
                                className="h-8 w-full rounded border border-slate-300 px-2 font-semibold"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[10px] text-slate-500">Months</label>
                              <input
                                type="number"
                                min={1}
                                max={24}
                                value={editDraft.months}
                                onChange={(e) => setEditDraft((d) => ({ ...d, months: e.target.value }))}
                                className="h-8 w-full rounded border border-slate-300 px-2"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[10px] text-slate-500">Mode</label>
                              <select
                                value={editDraft.payment_mode}
                                onChange={(e) => setEditDraft((d) => ({ ...d, payment_mode: e.target.value }))}
                                className="h-8 w-full rounded border border-slate-300 bg-white px-2"
                              >
                                <option value="Cash">Cash</option>
                                <option value="UPI">UPI</option>
                                <option value="Bank">Bank</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[10px] text-slate-500">Start Date</label>
                              <input
                                type="date"
                                value={editDraft.join_date}
                                onChange={(e) => setEditDraft((d) => ({ ...d, join_date: e.target.value }))}
                                className="h-8 w-full rounded border border-slate-300 px-1.5"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingPaymentId(null)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] text-slate-600"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={() => saveEditPayment(p)}
                              className="flex items-center gap-1 rounded bg-[#107C41] px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-60"
                            >
                              {savingEdit ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {fmtINR(p.amount)}
                            </span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="capitalize text-slate-600">{p.type || 'fee'}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-600">{p.months || 1} mo</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-500">{p.payment_mode}</span>
                            <p className="text-[10px] text-slate-400">
                              Start: {fmtDate(p.join_date || p.paid_at)} · Paid: {fmtDate(p.paid_at)}
                            </p>
                          </div>
                          {isOwner && can('can_renew_fee') && (
                            <button
                              type="button"
                              onClick={() => startEditPayment(p)}
                              className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-[#107C41] hover:text-[#107C41]"
                            >
                              <Edit3 size={11} /> Edit
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}