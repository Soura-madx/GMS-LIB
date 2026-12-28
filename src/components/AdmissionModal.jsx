import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, UserPlus, Sparkles, Tag } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from './Toast.jsx';
import ShiftBlocksEditor from './ShiftBlocksEditor.jsx';
import SplitPaymentInput, { EMPTY_SPLITS, evaluateSplits } from './SplitPaymentInput.jsx';
import {
  addDaysInput,
  addMonthsInput,
  applyOffer,
  fmtHour,
  fmtINR,
  freeStarts,
  spaceLabels,
  todayInput,
} from '../utils.js';
import { buildNotesWithMeta } from '../utils/studentFormat.js';

const MONTH_PRESETS = [1, 2, 3, 6, 12];
const SPLIT_SHIFT_MIN_SEAT = 5;
const SPLIT_SHIFT_MAX_SEAT = 10;

export default function AdmissionModal({
  seats = [],
  initialSeat = null,
  onClose,
  onSuccess,
}) {
  const { user, library, activeBranchId } = useAuth();
  const isOwner = user?.role === 'owner';
  const toast = useToast();
  const labels = spaceLabels(library?.business_type);
  const hasNonRes = Boolean(library?.features?.reserve_non_reserve);

  const plans = useMemo(
    () =>
      library?.slot_plans?.length
        ? library.slot_plans
        : [
            { hours: 6, monthly_fee: 600, non_reserved_fee: 450 },
            { hours: 12, monthly_fee: 900, non_reserved_fee: 700 },
            { hours: 24, monthly_fee: 1400, non_reserved_fee: 1000 },
          ],
    [library?.slot_plans]
  );

  const offers = library?.offers || [];
  const demoDays = Number(library?.demo_days || 2);
  const configuredRegFee = Number(library?.registration_fee || 0);

  const availableSeats = useMemo(
    () => seats.filter((s) => !s.is_fully_occupied),
    [seats]
  );

  const firstSeat = initialSeat || availableSeats[0] || seats[0] || null;

  const getPlanFee = (hrs, isNonRes) => {
    const p = plans.find((x) => Number(x.hours) === Number(hrs));
    if (!p) return 0;
    return isNonRes && Number(p.non_reserved_fee) > 0
      ? Number(p.non_reserved_fee)
      : Number(p.monthly_fee);
  };

  const defaultDur = Number(plans[0]?.hours || 12);

  const [seatType, setSeatType] = useState('reserved');
  const [admissionMode, setAdmissionMode] = useState(isOwner ? 'paid' : 'pending');
  const [pendingDays, setPendingDays] = useState('3');
  const [physicalSeatNumber, setPhysicalSeatNumber] = useState(
    firstSeat ? String(firstSeat.seat_number) : ''
  );

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [courseName, setCourseName] = useState('');
  const [aadharNumber, setAadharNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [isDemo, setIsDemo] = useState(false);
  const [useSplitShift, setUseSplitShift] = useState(false);
  const [shiftBlocks, setShiftBlocks] = useState([{ start_hour: 6, duration_hours: 6 }]);
  const [durationHours, setDurationHours] = useState(defaultDur);
  const [startHour, setStartHour] = useState(6);

  const [planMonths, setPlanMonths] = useState(1);
  const [offerIdx, setOfferIdx] = useState('');
  const [includeRegFee, setIncludeRegFee] = useState(configuredRegFee > 0);
  const [feeAmount, setFeeAmount] = useState(String(getPlanFee(defaultDur, false)));
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentSplits, setPaymentSplits] = useState(EMPTY_SPLITS);
  const [joinDate, setJoinDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [busy, setBusy] = useState(false);

  // Split Shift allowed ONLY for Physical Seat 5 to 10 (6 seats)
  const physicalSeatNum = Number(physicalSeatNumber) || 0;
  const canSplitShift =
    seatType === 'reserved' &&
    physicalSeatNum >= SPLIT_SHIFT_MIN_SEAT &&
    physicalSeatNum <= SPLIT_SHIFT_MAX_SEAT;

  useEffect(() => {
    if (!canSplitShift && useSplitShift) {
      setUseSplitShift(false);
    }
  }, [canSplitShift, useSplitShift]);

  const effectiveDuration = useSplitShift
    ? shiftBlocks.reduce((s, b) => s + (Number(b.duration_hours) || 0), 0)
    : Number(durationHours);

  // Auto-pick internal Quota Slot (seat_id) silently in background
  const resolvedSeatObj = useMemo(() => {
    if (seatType !== 'reserved') return null;

    const exact = availableSeats.find(
      (s) => Number(s.seat_number) === physicalSeatNum && Number(s.free_hours || 0) >= effectiveDuration
    );
    if (exact) return exact;

    if (
      initialSeat &&
      !initialSeat.is_fully_occupied &&
      Number(initialSeat.free_hours || 0) >= effectiveDuration
    ) {
      return initialSeat;
    }

    return (
      availableSeats.find((s) => Number(s.free_hours || 0) >= effectiveDuration) ||
      availableSeats[0] ||
      seats[0] ||
      null
    );
  }, [seatType, availableSeats, seats, physicalSeatNum, initialSeat, effectiveDuration]);

  const starts = useMemo(() => {
    if (seatType === 'non_reserved') return Array.from({ length: 24 }, (_, i) => i);
    if (!resolvedSeatObj) return [0];
    return freeStarts(resolvedSeatObj.hours || Array(24).fill(null), Number(durationHours));
  }, [seatType, resolvedSeatObj, durationHours]);

  useEffect(() => {
    if (seatType === 'reserved' && starts.length > 0 && !starts.includes(Number(startHour))) {
      setStartHour(starts[0]);
    }
  }, [starts, seatType, startHour]);

  const safeMonths = Math.max(1, Number(planMonths) || 1);
  const monthlyRate = getPlanFee(effectiveDuration, seatType === 'non_reserved');
  const baseTotal = isDemo ? 0 : monthlyRate * safeMonths;

  const evaluatedOffers = useMemo(
    () =>
      offers.map((o, idx) => {
        const minM = Number(o.min_months || 1);
        const slotHrs = Number(o.hours || 0);
        let reason = '';
        if (isDemo) reason = 'Disabled for demo';
        else if (slotHrs > 0 && slotHrs !== effectiveDuration) reason = `Only for ${slotHrs}h plan`;
        else if (safeMonths < minM) reason = `Min ${minM} mo`;
        const calc = applyOffer(baseTotal, o);
        return { idx, offer: o, eligible: !reason, reason, finalPrice: calc.total };
      }),
    [offers, isDemo, effectiveDuration, safeMonths, baseTotal]
  );

  const selectedOffer =
    offerIdx !== ''
      ? evaluatedOffers.find((e) => String(e.idx) === String(offerIdx) && e.eligible) || null
      : null;

  useEffect(() => {
    if (isDemo) {
      setOfferIdx('');
      setFeeAmount('0');
      return;
    }
    if (offerIdx !== '' && !selectedOffer) {
      setOfferIdx('');
      setFeeAmount(String(baseTotal));
      return;
    }
    setFeeAmount(String(selectedOffer ? selectedOffer.finalPrice : baseTotal));
  }, [baseTotal, isDemo, selectedOffer?.idx, selectedOffer?.finalPrice]);

  const finalMode = isOwner ? admissionMode : 'pending';
  const finalDemo = isOwner && isDemo;
  const regFeeApplied =
    !finalDemo && finalMode === 'paid' && configuredRegFee > 0 && includeRegFee
      ? configuredRegFee
      : 0;
  const feeNum = Math.max(0, Number(feeAmount) || 0);
  const discountAmount = finalDemo ? 0 : Math.max(0, baseTotal - feeNum);
  const totalPayable = feeNum + regFeeApplied;
  const payableNow = finalDemo ? feeNum : totalPayable;
  const splitCheck = evaluateSplits(finalMode === 'paid' || finalDemo ? paymentMode : 'Cash', paymentSplits, payableNow);

  const toggleDemo = (checked) => {
    setIsDemo(checked);
    if (checked) {
      setAdmissionMode('paid');
      setIncludeRegFee(false);
      setExpiryDate(joinDate ? addDaysInput(joinDate, demoDays) : '');
    } else {
      setIncludeRegFee(configuredRegFee > 0);
      setExpiryDate(joinDate ? addMonthsInput(joinDate, safeMonths) : '');
    }
  };

  const selectMonths = (m) => {
    const val = m === '' ? '' : Math.max(1, Math.min(24, Number(m)));
    setPlanMonths(val);
    if (!finalDemo && val && joinDate) setExpiryDate(addMonthsInput(joinDate, val));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (seatType === 'reserved' && !resolvedSeatObj?._id) {
      return toast.err(`No available ${labels.unit.toLowerCase()} capacity left.`);
    }
    if (seatType === 'reserved' && !physicalSeatNumber) {
      return toast.err('Please enter a Seat Number.');
    }
    if (seatType === 'reserved' && !useSplitShift && starts.length === 0) {
      return toast.err(`No free ${durationHours}h slot available right now.`);
    }
    if (!joinDate) {
      return toast.err('Please select a Join Date.');
    }
    if (!expiryDate) {
      return toast.err('Please select an Expiry Date.');
    }
    if ((finalMode === 'paid' || finalDemo) && paymentMode === 'Split' && !splitCheck.valid) {
      return toast.err(`Split payment must use at least 2 modes and total ${fmtINR(payableNow)}.`);
    }

    setBusy(true);
    try {
      const combinedNotes = buildNotesWithMeta({ courseName, aadharNumber, notes });
      const res = await api('/students', {
        method: 'POST',
        body: {
          branch_id: activeBranchId,
          seat_type: seatType,
          seat_id: seatType === 'reserved' ? resolvedSeatObj._id : null,
          physical_seat_number:
            seatType === 'reserved' && physicalSeatNumber ? Number(physicalSeatNumber) : undefined,
          name: name.trim(),
          phone,
          notes: combinedNotes,
          is_demo: finalDemo,
          admission_mode: finalDemo ? 'paid' : finalMode,
          pending_days: finalMode === 'pending' ? Math.max(0, Number(pendingDays) || 0) : 0,
          start_hour: useSplitShift
            ? Number(shiftBlocks[0]?.start_hour || 0)
            : Number(durationHours) >= 24
            ? 0
            : Number(startHour),
          duration_hours: effectiveDuration,
          shift_blocks: useSplitShift ? shiftBlocks : null,
          plan_months: finalDemo ? 1 : safeMonths,
          fee_amount: feeNum,
          registration_fee: regFeeApplied,
          offer_label: selectedOffer?.offer?.label || '',
          discount_amount: discountAmount,
          payment_mode: splitCheck.payment_mode,
          ...(splitCheck.payment_splits ? { payment_splits: splitCheck.payment_splits } : {}),
          join_date: joinDate,
          expiry_date: expiryDate,
        },
      });
      toast.ok(
        finalMode === 'pending'
          ? `${name} added as Pending Approval.`
          : res.receipt_sent
          ? `${name} admitted & WhatsApp receipt sent.`
          : `${name} admitted successfully.`
      );
      onSuccess();
      onClose();
    } catch (err) {
      toast.err(err.message || 'Admission failed');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#107C41]';
  const labelCls = 'mb-1 block text-[11px] font-medium text-slate-600';

  return createPortal(
    <div
      data-modal-open="true"
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#107C41] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <UserPlus size={16} />
            <h2 className="text-sm font-semibold">New {labels.member} Admission</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/15">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="flex-1 space-y-3.5 overflow-y-auto p-5 text-xs">
          {/* Paid vs Pending + Demo (Owner Only; Staff always Pending) */}
          {isOwner ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setAdmissionMode('paid')}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    admissionMode === 'paid' ? 'bg-[#107C41] text-white' : 'text-slate-600'
                  }`}
                >
                  Paid Admission
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsDemo(false);
                    setAdmissionMode('pending');
                  }}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    admissionMode === 'pending' ? 'bg-amber-600 text-white' : 'text-slate-600'
                  }`}
                >
                  Pending Payment
                </button>
              </div>

              {library?.demo_enabled !== false && admissionMode === 'paid' && (
                <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700">
                  <input
                    type="checkbox"
                    className="accent-sky-600"
                    checked={isDemo}
                    onChange={(e) => toggleDemo(e.target.checked)}
                  />
                  <Sparkles size={11} /> {demoDays}d Demo
                </label>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
              Staff Entry: Student will be saved as <strong>Pending</strong> until Owner approves.
            </div>
          )}

          {/* Reserved / Non-Reserved */}
          {hasNonRes && (
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setSeatType('reserved')}
                className={`rounded-md py-1.5 font-medium transition ${
                  seatType === 'reserved' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Reserved {labels.unit}
              </button>
              <button
                type="button"
                onClick={() => setSeatType('non_reserved')}
                className={`rounded-md py-1.5 font-medium transition ${
                  seatType === 'non_reserved' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Non-Reserved
              </button>
            </div>
          )}

          {/* Seat Number ONLY */}
          {seatType === 'reserved' && (
            <div>
              <label className={labelCls}>Seat Number *</label>
              <input
                type="number"
                min={1}
                max={9999}
                required
                className={`${inputCls} font-semibold`}
                placeholder="e.g. 5"
                value={physicalSeatNumber}
                onChange={(e) => setPhysicalSeatNumber(e.target.value)}
              />
            </div>
          )}

          {/* Student Info */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={labelCls}>Student Name *</label>
              <input
                className={inputCls}
                placeholder="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className={labelCls}>WhatsApp Phone *</label>
              <input
                className={inputCls}
                placeholder="10-digit number"
                maxLength={10}
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={labelCls}>Course Name</label>
              <input
                className={inputCls}
                placeholder="e.g. UPSC, SSC, NEET"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Aadhar Number</label>
              <input
                className={inputCls}
                placeholder="12-digit ID (optional)"
                maxLength={12}
                inputMode="numeric"
                value={aadharNumber}
                onChange={(e) => setAadharNumber(e.target.value.replace(/\D/g, ''))}
              />
            </div>
          </div>

          {/* Shift Timing + Split Shift (ONLY for Seat 5 to 10) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">Shift Timing</span>
              {canSplitShift && (
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={useSplitShift}
                    onChange={(e) => setUseSplitShift(e.target.checked)}
                  />
                  Use Split Shifts
                </label>
              )}
            </div>

            {useSplitShift && canSplitShift ? (
              <ShiftBlocksEditor blocks={shiftBlocks} onChange={setShiftBlocks} />
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={labelCls}>Shift Slot</label>
                  <select
                    className={inputCls}
                    value={durationHours}
                    onChange={(e) => setDurationHours(Number(e.target.value))}
                  >
                    {plans.map((p) => (
                      <option key={p.hours} value={p.hours}>
                        {p.hours}h — {fmtINR(getPlanFee(p.hours, seatType === 'non_reserved'))}/mo
                      </option>
                    ))}
                  </select>
                </div>
                {Number(durationHours) < 24 && (
                  <div>
                    <label className={labelCls}>Start Time</label>
                    {starts.length === 0 ? (
                      <div className="flex h-9 items-center rounded border border-amber-200 bg-amber-50 px-2 text-[11px] text-amber-800">
                        No free slot
                      </div>
                    ) : (
                      <select
                        className={inputCls}
                        value={startHour}
                        onChange={(e) => setStartHour(Number(e.target.value))}
                      >
                        {starts.map((h) => (
                          <option key={h} value={h}>
                            {fmtHour(h)} – {fmtHour(h + Number(durationHours))}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Plan Months + Offer + Reg Fee */}
          {!finalDemo && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-medium text-slate-600">Months:</span>
                {MONTH_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => selectMonths(m)}
                    className={`rounded border px-2.5 py-1 font-medium ${
                      safeMonths === m
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {m} mo
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={planMonths}
                  onChange={(e) => selectMonths(e.target.value)}
                  className="h-7 w-14 rounded border border-slate-300 px-1.5 text-center"
                />
              </div>

              {evaluatedOffers.length > 0 && (
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                    <Tag size={11} /> Offer / Discount
                  </label>
                  <select
                    className={inputCls}
                    value={offerIdx}
                    onChange={(e) => setOfferIdx(e.target.value)}
                  >
                    <option value="">No offer ({fmtINR(baseTotal)})</option>
                    {evaluatedOffers.map(({ idx, offer, eligible, reason, finalPrice }) => (
                      <option key={idx} value={String(idx)} disabled={!eligible}>
                        {offer.label} — {eligible ? fmtINR(finalPrice) : reason}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {finalMode === 'paid' && configuredRegFee > 0 && (
                <label className="flex cursor-pointer items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <span>Include Registration Fee ({fmtINR(configuredRegFee)})</span>
                  <input
                    type="checkbox"
                    checked={includeRegFee}
                    onChange={(e) => setIncludeRegFee(e.target.checked)}
                  />
                </label>
              )}
            </>
          )}

          {/* Fee + Payment Mode */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={labelCls}>
                {finalDemo ? 'Demo Fee (₹)' : 'Monthly / Plan Fee (₹)'}
              </label>
              <input
                type="number"
                min={0}
                className={`${inputCls} font-semibold`}
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                required
              />
            </div>
            {finalMode === 'paid' || finalDemo ? (
              <div>
                <label className={labelCls}>Payment Mode</label>
                <select
                  className={inputCls}
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank">Bank</option>
                  <option value="Split">Split (Multi)</option>
                </select>
              </div>
            ) : (
              <div>
                <label className={labelCls}>Pending Grace Days</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  className={inputCls}
                  value={pendingDays}
                  onChange={(e) => setPendingDays(e.target.value)}
                />
              </div>
            )}
          </div>

          {(finalMode === 'paid' || finalDemo) && paymentMode === 'Split' && (
            <SplitPaymentInput
              totalAmount={payableNow}
              splits={paymentSplits}
              onChange={setPaymentSplits}
            />
          )}

          {/* Dates */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={labelCls}>Join Date *</label>
              <input
                type="date"
                className={inputCls}
                value={joinDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setJoinDate(val);
                  if (val) {
                    setExpiryDate(finalDemo ? addDaysInput(val, demoDays) : addMonthsInput(val, safeMonths));
                  } else {
                    setExpiryDate('');
                  }
                }}
                required
              />
            </div>
            <div>
              <label className={labelCls}>Expiry Date</label>
              <input
                type="date"
                className={inputCls}
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || ((finalMode === 'paid' || finalDemo) && paymentMode === 'Split' && !splitCheck.valid)}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#107C41] text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            {finalMode === 'pending'
              ? 'Save as Pending Approval'
              : finalDemo
              ? `Start ${demoDays}-Day Demo${feeNum > 0 ? ` · ${fmtINR(feeNum)}` : ' (Free)'}`
              : `Confirm Admission · ${fmtINR(totalPayable)}`}
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
}
