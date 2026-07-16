function parseTimeToSeconds(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw).trim();
  if (!s) return NaN;

  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);

  const parts = s.split(':');
  if (parts.length === 2) {
    const minutes = parseFloat(parts[0]);
    const seconds = parseFloat(parts[1]);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) return NaN;
    return minutes * 60 + seconds;
  }
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]);
    const minutes = parseFloat(parts[1]);
    const seconds = parseFloat(parts[2]);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return NaN;
    if (hours < 0 || minutes < 0 || seconds < 0) return NaN;
    return hours * 3600 + minutes * 60 + seconds;
  }

  return NaN;
}

function formatSecPart(seconds) {
  const rounded = Math.round(seconds * 100) / 100;
  if (Number.isInteger(rounded)) return String(Math.floor(rounded)).padStart(2, '0');
  const text = rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return rounded < 10 ? text.padStart(4, '0') : text;
}

function formatSecondsToTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${formatSecPart(s)}`;
  }
  return `${m}:${formatSecPart(s)}`;
}

module.exports = { parseTimeToSeconds, formatSecondsToTime };
