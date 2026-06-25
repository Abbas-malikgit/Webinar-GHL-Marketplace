// ─── GHL custom field keys (matches the tested commit) ───────
// Auto-created on install (see ensureCustomFields in ghlApi.js).
export const FIELDS = {
  webinarRegisteredDate: 'webinar_registered_date', // Date — when they registered
  webinarDate:           'webinar_date',            // Date — scheduled session date
  webinarTime:           'webinar_time',            // Text — scheduled session time (webinar's local TZ)
  webinarType:           'webinar_type',            // Text — WebinarJam / EverWebinar / Unknown
  webinarAttended:       'webinar_attended',        // Single Option Yes/No
  replayWatched:         'replay_watched',          // Text
  liveRoomLink:          'live_room_link',          // Text — per-registrant tokenized URL
  replayRoomLink:        'replay_room_link',        // Text — per-registrant tokenized URL
  eventTimeInEst:        'event_time_in_est',       // Text — "MM-DD-YYYY HH:MM AM/PM" for GHL Set Event Time
};

// Definitions used to auto-provision the fields on install.
export const FIELD_DEFINITIONS = [
  { key: FIELDS.webinarRegisteredDate, name: 'Webinar Registered Date', dataType: 'DATE' },
  { key: FIELDS.webinarDate,           name: 'Webinar Date',            dataType: 'DATE' },
  { key: FIELDS.webinarTime,           name: 'Webinar Time',            dataType: 'TEXT' },
  { key: FIELDS.webinarType,           name: 'Webinar Type',            dataType: 'TEXT' },
  { key: FIELDS.webinarAttended,       name: 'Webinar Attended',        dataType: 'SINGLE_OPTIONS', options: ['Yes', 'No'] },
  { key: FIELDS.replayWatched,         name: 'Replay Watched',          dataType: 'TEXT' },
  { key: FIELDS.liveRoomLink,          name: 'Live Room Link',          dataType: 'TEXT' },
  { key: FIELDS.replayRoomLink,        name: 'Replay Room Link',        dataType: 'TEXT' },
  { key: FIELDS.eventTimeInEst,        name: 'Event Time In Est',       dataType: 'TEXT' },
];

// ─── Field builders ──────────────────────────────────────────

function field(key, value) {
  if (value === undefined || value === null || value === '') return null;
  return { key, field_value: String(value) };
}

function dateField(key, value) {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return { key, field_value: d.toISOString().split('T')[0] };
}

// Converts scheduledDate (YYYY-MM-DD) + scheduledTime ("8:00 AM") from the
// given source timezone into EST, formatted as MM-DD-YYYY HH:MM AM/PM.
// Accepts IANA names ("Asia/Karachi") and numeric offsets ("GMT+05:00").
// Anything else returns null (better blank than wrong). [ported verbatim]
export function convertToEST(dateStr, timeStr, sourceTimezone) {
  if (!dateStr || !timeStr || !sourceTimezone) return null;

  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;

  let h = parseInt(match[1]);
  const m = parseInt(match[2]);
  const ap = match[3].toUpperCase();
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;

  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return null;

  const tz = String(sourceTimezone).trim();
  let utcMs;

  const offsetMatch = tz.match(/^(?:GMT|UTC)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i);
  if (offsetMatch) {
    const sign  = offsetMatch[1] === '-' ? -1 : 1;
    const offH  = parseInt(offsetMatch[2], 10);
    const offM  = parseInt(offsetMatch[3] || '0', 10);
    const offMs = sign * (offH * 3600000 + offM * 60000);
    utcMs = Date.UTC(year, month - 1, day, h, m) - offMs;
  } else {
    try {
      const fakeUTC = new Date(Date.UTC(year, month - 1, day, h, m));
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      }).formatToParts(fakeUTC).reduce((a, p) => { a[p.type] = p.value; return a; }, {});

      const aY = parseInt(parts.year);
      const aMo = parseInt(parts.month);
      const aD = parseInt(parts.day);
      const aH = parseInt(parts.hour === '24' ? '0' : parts.hour);
      const aMin = parseInt(parts.minute);
      const apparentLocalMs = Date.UTC(aY, aMo - 1, aD, aH, aMin);

      utcMs = 2 * fakeUTC.getTime() - apparentLocalMs;
    } catch {
      console.warn(`⚠️  Unrecognised timezone "${tz}" — leaving Event Time in EST blank`);
      return null;
    }
  }

  const estParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: '2-digit', day: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(utcMs)).reduce((a, p) => { a[p.type] = p.value; return a; }, {});

  return `${estParts.month}-${estParts.day}-${estParts.year} ${estParts.hour}:${estParts.minute} ${estParts.dayPeriod}`;
}

export function buildCustomFields(data) {
  const fields = [];
  const push = (item) => item && fields.push(item);

  push(dateField(FIELDS.webinarRegisteredDate, data.registeredAt));
  push(dateField(FIELDS.webinarDate,           data.scheduledDate));
  push(field(FIELDS.webinarTime,               data.scheduledTime));
  push(field(FIELDS.webinarType,               data.webinarType));

  // Combined date+time in EST for GHL "Set Event Time" workflow action.
  const estFormatted = convertToEST(data.scheduledDate, data.scheduledTime, data.webinarTimezone);
  if (data.scheduledDate && data.scheduledTime) {
    console.log(`🕐 EST conversion: ${data.scheduledDate} ${data.scheduledTime} (${data.webinarTimezone || 'NO TZ'}) → ${estFormatted || 'BLANK'}`);
  }
  push(field(FIELDS.eventTimeInEst, estFormatted));

  if (data.attended !== undefined)
    push(field(FIELDS.webinarAttended, data.attended ? 'Yes' : 'No'));

  if (data.replayWatched !== undefined)
    push(field(FIELDS.replayWatched, data.replayWatched ? 'Yes' : 'No'));

  if (data.liveRoomLink)   push(field(FIELDS.liveRoomLink,   data.liveRoomLink));
  if (data.replayRoomLink) push(field(FIELDS.replayRoomLink, data.replayRoomLink));

  return fields.filter(Boolean);
}

// Normalize a GHL fieldKey ("contact.webinar_attended") to our bare key.
export function bareKey(fieldKey) {
  if (!fieldKey) return '';
  return String(fieldKey).split('.').pop().toLowerCase();
}
