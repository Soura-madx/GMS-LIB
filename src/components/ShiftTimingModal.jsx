import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, Clock } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import ShiftBlocksEditor from './ShiftBlocksEditor.jsx';
import { getShiftBlocks } from '../utils/studentFormat.js';

export default function ShiftTimingModal({ student, onClose, onSaved }) {
  const toast = useToast();
  const [blocks, setBlocks] = useState(() => getShiftBlocks(student));
  const [busy, setBusy] = useState(false);

  const totalHours = blocks.reduce((sum, b) => sum + (Number(b.duration_hours) || 0), 0);

  const save = async (e) => {
    e.preventDefault();
    if (!blocks.length) return toast.err('Add at least one shift slot');
    if (totalHours < 1 || totalHours > 24) return toast.err('Total shift hours must be between 1 and 24');

    setBusy(true);
    try {
      const first = blocks[0];
      const payload = {
        seat_type: student.seat_type || 'reserved',
        seat_id:
          student.seat_type === 'non_reserved'
            ? null
            : student.seat_id?._id || student.seat_id || null,
        physical_seat_number: student.seat_number || undefined,
        start_hour: Number(first.start_hour || 0),
        duration_hours: totalHours,
        shift_blocks: blocks,
        extra_amount: 0,
        payment_mode: 'Cash',
      };

      try {
        await api(`/students/${student._id}/change-shift`, {
          method: 'POST',
          body: payload,
        });
      } catch (err) {
        // Fallback to PUT /students/:id if /change-shift is not mounted
        if (String(err.message || '').includes('404') || String(err.message || '').includes('Cannot POST')) {
          await api(`/students/${student._id}`, {
            method: 'PUT',
            body: {
              start_hour: payload.start_hour,
              duration_hours: payload.duration_hours,
              shift_blocks: payload.shift_blocks,
            },
          });
        } else {
          throw err;
        }
      }

      toast.ok(`Shift timing updated for ${student.name} (${totalHours}h)`);
      onSaved();
      onClose();
    } catch (err) {
      toast.err(err.message || 'Could not update shift timing');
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
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Clock size={15} className="text-[#107C41]" /> Manage Shift Timing
            </h3>
            <p className="text-[11px] text-slate-500">
              {student.name} · {student.seat_type === 'non_reserved' ? 'Non-Reserved' : `Seat #${student.seat_number}`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={save} className="space-y-3.5">
          <ShiftBlocksEditor blocks={blocks} onChange={setBlocks} />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#107C41] py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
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
