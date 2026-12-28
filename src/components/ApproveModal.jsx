import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, CheckCircle2 } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { fmtINR } from '../utils.js';
import SplitPaymentInput, { EMPTY_SPLITS, evaluateSplits } from './SplitPaymentInput.jsx';

export default function ApproveModal({ student, onClose, onApproved }) {
  const toast = useToast();
  const [months, setMonths] = useState(String(student.plan_months || 1));
  const [amount, setAmount] = useState(String(student.fee_amount || 0));
  const [mode, setMode] = useState('Cash');
  const [paymentSplits, setPaymentSplits] = useState(EMPTY_SPLITS);
  const [busy, setBusy] = useState(false);
  const totalAmt = Math.max(0, Number(amount) || 0);
  const splitCheck = evaluateSplits(mode, paymentSplits, totalAmt);

  const submit = async (e) => {
    e.preventDefault();
    if (mode === 'Split' && !splitCheck.valid) {
      return toast.err(`Split payment must use at least 2 modes and total ${fmtINR(totalAmt)}.`);
    }
    setBusy(true);
    try {
      await api(`/students/${student._id}/approve-payment`, {
        method: 'POST',
        body: {
          plan_months: Math.max(1, Number(months) || 1),
          amount: Math.max(0, Number(amount) || 0),
          payment_mode: splitCheck.payment_mode,
          ...(splitCheck.payment_splits ? { payment_splits: splitCheck.payment_splits } : {}),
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
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Approve Pending Payment</h3>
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
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Amount (₹)</label>
              <input
                type="number"
                min={0}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-semibold outline-none focus:border-[#107C41]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Months</label>
              <input
                type="number"
                min={1}
                max={24}
                required
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 px-2.5 outline-none focus:border-[#107C41]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Payment Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 outline-none focus:border-[#107C41]"
            >
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank">Bank</option>
              <option value="Split">Split (Multi)</option>
            </select>
          </div>

          {mode === 'Split' && (
            <SplitPaymentInput
              totalAmount={totalAmt}
              splits={paymentSplits}
              onChange={setPaymentSplits}
            />
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-slate-300 bg-white py-2 font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || (mode === 'Split' && !splitCheck.valid)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
              Approve
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
