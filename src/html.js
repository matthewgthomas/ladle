const htmlCharacters = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => htmlCharacters[character]);
}

export function externalUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function isLocalDishImage(path) {
  return typeof path === 'string'
    && /^images\/(?:[a-z0-9_-]+\/)*[a-z0-9][a-z0-9_-]*\.(?:svg|webp|avif|png|jpe?g)$/i.test(path);
}

export function dateLabel(date) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

export function issueLabel(number) {
  return '#' + String(number).padStart(3, '0');
}

export function percent(value) {
  return Math.round(value * 100) + '%';
}
