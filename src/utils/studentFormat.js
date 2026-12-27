const COURSE_PREFIX = '[COURSE:';
const AADHAR_PREFIX = '[AADHAR:';

export function extractCourseName(notes = '') {
  const m = String(notes || '').match(/\[COURSE:([^\]]+)\]/i);
  return m ? m[1].trim() : '';
}

export function extractAadharNumber(notes = '') {
  const m = String(notes || '').match(/\[AADHAR:([^\]]+)\]/i);
  return m ? m[1].trim() : '';
}

export function stripCourseFromNotes(notes = '') {
  return String(notes || '')
    .replace(/\[COURSE:[^\]]+\]\s*/gi, '')
    .replace(/\[AADHAR:[^\]]+\]\s*/gi, '')
    .trim();
}

export function buildNotesWithMeta({ courseName = '', aadharNumber = '', notes = '' } = {}) {
  const parts = [];
  const c = String(courseName || '').trim();
  const a = String(aadharNumber || '').replace(/\D/g, '').slice(0, 12);
  const n = stripCourseFromNotes(notes);
  if (c) parts.push(`${COURSE_PREFIX}${c}]`);
  if (a) parts.push(`${AADHAR_PREFIX}${a}]`);
  if (n) parts.push(n);
  return parts.join(' ');
}

export function buildNotesWithCourse(courseName = '', notes = '') {
  return buildNotesWithMeta({ courseName, aadharNumber: extractAadharNumber(notes), notes });
}

function fmtHour(h) {
  const hr = ((Number(h) % 24) + 24) % 24;
  if (hr === 0) return '12 AM';
  if (hr === 12) return '12 PM';
  return hr < 12 ? `${hr} AM` : `${hr - 12} PM`;
}

export function getShiftBlocks(student) {
  let blocks = student?.shift_blocks;
  if (typeof blocks === 'string') {
    try {
      blocks = JSON.parse(blocks);
    } catch {
      blocks = null;
    }
  }
  if (Array.isArray(blocks) && blocks.length > 0) {
    return blocks.map((b) => ({
      start_hour: Number(b.start_hour ?? 0),
      duration_hours: Number(b.duration_hours ?? 1),
    }));
  }
  return [
    {
      start_hour: Number(student?.start_hour ?? 0),
      duration_hours: Number(student?.duration_hours ?? 12),
    },
  ];
}

export function getShiftTimingText(student) {
  if (student?.shift_summary) return String(student.shift_summary).replace(/\s*\(\d+h\)\s*$/, '');
  const blocks = getShiftBlocks(student);
  const total = blocks.reduce((s, b) => s + (Number(b.duration_hours) || 0), 0);
  if (total >= 24) return '24h Full Day';
  return blocks
    .map((b) => `${fmtHour(b.start_hour)} - ${fmtHour(Number(b.start_hour) + Number(b.duration_hours))}`)
    .join(', ');
}

export function getShiftHoursText(student) {
  const blocks = getShiftBlocks(student);
  return `${blocks.reduce((s, b) => s + (Number(b.duration_hours) || 0), 0)}h`;
}

export function getNameNumberColorClass(student) {
  if (!student) return '';
  if (student.status === 'vacated') return 'bg-slate-100 text-slate-600';
  if (student.status === 'pending' || student.payment_status === 'pending') {
    return 'bg-amber-100 text-amber-900 font-medium';
  }
  if (student.is_demo && student.color_status !== 'expired') {
    return 'bg-sky-100 text-sky-900 font-medium';
  }
  const days = Number(student.days_left);
  if (Number.isFinite(days)) {
    if (days <= 0) return 'bg-rose-100 text-rose-900 font-medium';
    if (days <= 3) return 'bg-yellow-100 text-yellow-900 font-medium';
  }
  return 'bg-emerald-100 text-emerald-900 font-medium';
}